-- ============================================================================
-- OnSocial Leaderboard, Reputation & Rankings
-- ============================================================================
-- Live views for leaderboard rankings, reputation scores, and per-partner /
-- per-group activity metrics.
--
-- Depends on: boost_schema.sql       → booster_state
--   rewards_schema.sql     → rewards_events
--   core_schema.sql        → posts_current (table),
--   core_schema_views.sql  → reaction_counts, standings_current,
--                             endorsements_current, standing_counts,
--                             standing_out_counts, mutual_standings_current
--   scarces_schema.sql     → scarces_events
--   social_spend_schema.sql→ social_spend_events (paid inbound social)
--   core views             → thread_replies, quotes (conversation received)
--
-- Views:
--   1. leaderboard_boost       — ranked by live effective_boost (expired locks excluded)
--   2. leaderboard_rewards     — ranked by total_earned
--   3. leaderboard_snapshots   — daily historical rankings (table)
--   4. reward_activity_daily   — daily earnings per user
--   5. reward_weights          — standing × boost multiplier
--   6. content_activity        — posts, replies, reactions, active days
--   7. scarces_activity         — scarce creation, sales, revenue
--   8. reputation_scores       — composite reputation per user (v1)
--   9. leaderboard_agent_features — deterministic rank-consumer signals
--  10. leaderboard_by_app      — per-partner rankings
--  11. leaderboard_by_group    — per-community rankings
--  12. app_reputation          — per-dApp aggregate health score
--  13. profile_discover        — Discover soft-rank (reputation × confidence)
--
-- Ranking views are regular live views. Use snapshot_leaderboard() only when
-- persisting daily historical rankings.
-- ============================================================================

-- Live pool weight: expired locks (unlock_at reached) count as 0.
-- unlock_at is nanoseconds; 0 means unlocked / unknown.
-- Same 30-day month as contracts/boost-onsocial MONTH_NS.
CREATE OR REPLACE FUNCTION boost_live_effective_boost(
  effective_boost TEXT,
  unlock_at BIGINT
)
RETURNS TEXT
LANGUAGE sql
STABLE
AS $$
  SELECT CASE
    WHEN COALESCE(unlock_at, 0) > 0
      AND unlock_at <= (EXTRACT(EPOCH FROM (NOW() AT TIME ZONE 'utc')) * 1000000000)::BIGINT
    THEN '0'
    ELSE COALESCE(NULLIF(effective_boost, ''), '0')
  END
$$;

-- ────────────────────────────────────────────────────────────────────────────
-- 1. leaderboard_boost — ranked by live effective_boost
-- ────────────────────────────────────────────────────────────────────────────

CREATE OR REPLACE VIEW leaderboard_boost AS
SELECT
  account_id,
  locked_amount,
  live_boost AS effective_boost,
  lock_months,
  total_claimed,
  total_credits_purchased,
  last_event_block,
  RANK() OVER (ORDER BY live_boost::NUMERIC DESC) AS rank
FROM (
  SELECT
    account_id,
    locked_amount,
    boost_live_effective_boost(effective_boost, unlock_at) AS live_boost,
    lock_months,
    total_claimed,
    total_credits_purchased,
    last_event_block
  FROM booster_state
) live
WHERE live_boost != '0';

-- ────────────────────────────────────────────────────────────────────────────
-- 2. leaderboard_rewards — ranked by total earned rewards
-- ────────────────────────────────────────────────────────────────────────────

CREATE OR REPLACE VIEW leaderboard_rewards AS
WITH earned AS (
  SELECT
    account_id,
    SUM(amount::NUMERIC)  AS total_earned,
    COUNT(*)              AS credit_count,
    MAX(block_height)     AS last_credit_block
  FROM rewards_events
  WHERE event_type = 'REWARD_CREDITED'
    AND amount IS NOT NULL AND amount != ''
  GROUP BY account_id
),
claimed AS (
  SELECT
    account_id,
    SUM(amount::NUMERIC)  AS total_claimed,
    MAX(block_height)     AS last_claim_block
  FROM rewards_events
  WHERE event_type = 'REWARD_CLAIMED'
    AND amount IS NOT NULL AND amount != ''
  GROUP BY account_id
)
SELECT
  e.account_id,
  e.total_earned,
  COALESCE(c.total_claimed, 0)                        AS total_claimed,
  e.total_earned - COALESCE(c.total_claimed, 0)        AS unclaimed,
  e.credit_count,
  e.last_credit_block,
  c.last_claim_block,
  RANK() OVER (ORDER BY e.total_earned DESC)           AS rank
FROM earned e
LEFT JOIN claimed c ON c.account_id = e.account_id;

-- ────────────────────────────────────────────────────────────────────────────
-- 3. leaderboard_snapshot — periodic snapshots for historical rankings
-- ────────────────────────────────────────────────────────────────────────────
-- Backend-scheduled table for historical ranking snapshots.
-- ────────────────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS leaderboard_snapshots (
  id SERIAL PRIMARY KEY,
  snapshot_date DATE NOT NULL DEFAULT CURRENT_DATE,
  account_id TEXT NOT NULL,
  effective_boost NUMERIC NOT NULL DEFAULT 0,
  total_earned NUMERIC NOT NULL DEFAULT 0,
  total_claimed NUMERIC NOT NULL DEFAULT 0,
  composite_score NUMERIC NOT NULL DEFAULT 0,
  rank INTEGER NOT NULL,
  UNIQUE(snapshot_date, account_id)
);

CREATE INDEX IF NOT EXISTS idx_leaderboard_snapshots_date
  ON leaderboard_snapshots(snapshot_date);
CREATE INDEX IF NOT EXISTS idx_leaderboard_snapshots_account
  ON leaderboard_snapshots(account_id);
CREATE INDEX IF NOT EXISTS idx_leaderboard_snapshots_rank
  ON leaderboard_snapshots(snapshot_date, rank);

-- ────────────────────────────────────────────────────────────────────────────
-- 4. reward_activity_daily — daily reward credit aggregation per user
-- ────────────────────────────────────────────────────────────────────────────
-- Useful for "daily earnings" charts and activity heatmaps.

CREATE OR REPLACE VIEW reward_activity_daily AS
SELECT
  account_id,
  -- Approximate day from block_timestamp (nanoseconds → date)
  DATE(TO_TIMESTAMP(block_timestamp / 1000000000)) AS activity_date,
  COUNT(*)                                          AS credit_count,
  SUM(amount::NUMERIC)                              AS total_amount,
  MAX(block_height)                                 AS last_block
FROM rewards_events
WHERE event_type = 'REWARD_CREDITED'
  AND amount IS NOT NULL AND amount != ''
GROUP BY account_id, DATE(TO_TIMESTAMP(block_timestamp / 1000000000));

-- ────────────────────────────────────────────────────────────────────────────
-- 5. reward_weights — standing-with count feeds into reward multiplier
-- ────────────────────────────────────────────────────────────────────────────
-- The reward worker reads this view when crediting rewards.
-- More people standing with you = higher multiplier on your content rewards.
-- Logarithmic scale: 0→10 standings matters a lot, 1000→1010 barely matters.
-- Boost lock also contributes (existing tokenomics).
-- ────────────────────────────────────────────────────────────────────────────

CREATE OR REPLACE VIEW reward_weights AS
WITH accounts AS (
  SELECT account_id FROM standing_counts
  UNION
  SELECT account_id FROM standing_out_counts
  UNION
  SELECT account_id FROM booster_state
  UNION
  SELECT account_id FROM leaderboard_rewards
  UNION
  SELECT account_id FROM posts_current
)
SELECT
  a.account_id,
  COALESCE(r.total_earned, 0)                     AS total_earned,
  COALESCE(r.total_claimed, 0)                    AS total_claimed,
  COALESCE(s.standing_with_count, 0)               AS standing_with_count,
  COALESCE(live.effective_boost, '0')::NUMERIC     AS effective_boost,
  COALESCE(b.lock_months, 0)                        AS lock_months,
  -- Standing weight: logarithmic (diminishing returns)
  (1.0 + LN(GREATEST(COALESCE(s.standing_with_count, 0), 1)))
                                                    AS standing_multiplier,
  -- Boost weight: linear with locked tokens
  (1.0 + COALESCE(live.effective_boost, '0')::NUMERIC / 1e18)
                                                    AS boost_multiplier,
  -- Combined reward multiplier
  (1.0 + LN(GREATEST(COALESCE(s.standing_with_count, 0), 1)))
    * (1.0 + COALESCE(live.effective_boost, '0')::NUMERIC / 1e18)
                                                    AS reward_multiplier
FROM accounts a
LEFT JOIN leaderboard_rewards r ON r.account_id = a.account_id
LEFT JOIN standing_counts s ON s.account_id = a.account_id
LEFT JOIN booster_state b ON b.account_id = a.account_id
LEFT JOIN leaderboard_boost live ON live.account_id = a.account_id
WHERE a.account_id IS NOT NULL AND a.account_id != '';

-- ────────────────────────────────────────────────────────────────────────────
-- 6. content_activity — per-user content creation and engagement metrics
-- ────────────────────────────────────────────────────────────────────────────
-- Aggregates post count, reply ratio, reactions received, active days, etc.
-- Used as input to the reputation score.
-- Depends on: posts_current (table), reaction_counts (view)
-- ────────────────────────────────────────────────────────────────────────────

DROP VIEW IF EXISTS content_activity CASCADE;

CREATE VIEW content_activity AS
SELECT
  p.account_id,
  COUNT(*)                                                    AS total_posts,
  COUNT(*) FILTER (WHERE p.parent_author IS NOT NULL
                     AND p.parent_author != '')                AS reply_count,
  COUNT(*) FILTER (WHERE p.ref_author IS NOT NULL
                     AND p.ref_author != '')                   AS quote_count,
  COUNT(*) FILTER (WHERE p.group_id IS NOT NULL
                     AND p.group_id != '')                     AS group_posts,
  -- Engagement received: total reactions across all posts
  COALESCE(SUM(rc.reaction_count), 0)                         AS total_reactions_received,
  -- Average reactions per post (content quality signal)
  ROUND(COALESCE(SUM(rc.reaction_count), 0)::NUMERIC
        / GREATEST(COUNT(*), 1), 2)                           AS avg_reactions_per_post,
  -- Distinct active days (lifetime)
  COUNT(DISTINCT DATE(TO_TIMESTAMP(p.block_timestamp / 1e9))) AS active_days,
  -- Distinct active days in the trailing 90d window (recency)
  COUNT(DISTINCT DATE(TO_TIMESTAMP(p.block_timestamp / 1e9)))
    FILTER (
      WHERE TO_TIMESTAMP(p.block_timestamp / 1e9)
            >= (NOW() AT TIME ZONE 'utc') - INTERVAL '90 days'
    )                                                         AS recent_active_days,
  -- Distinct conversation partners (unique people replied to)
  COUNT(DISTINCT p.parent_author) FILTER (
    WHERE p.parent_author IS NOT NULL AND p.parent_author != ''
  )                                                           AS unique_reply_targets,
  MAX(p.block_height)                                         AS last_post_block
FROM posts_current p
LEFT JOIN reaction_counts rc
  ON rc.post_owner = p.account_id
 AND rc.post_path  = 'post/' || p.post_id
GROUP BY p.account_id;

-- ────────────────────────────────────────────────────────────────────────────
-- 7. scarces_activity — per-user scarces marketplace activity
-- ────────────────────────────────────────────────────────────────────────────
-- Aggregates creation, sales, purchases, revenue.
-- Depends on: scarces_schema.sql (scarces_events)
-- ────────────────────────────────────────────────────────────────────────────

CREATE OR REPLACE VIEW scarces_activity AS
WITH activity AS (
  -- Creation activity belongs to the owner/creator, not always the event author.
  SELECT
    COALESCE(NULLIF(owner_id, ''), NULLIF(creator_id, ''), NULLIF(author, '')) AS account_id,
    CASE
      WHEN operation IN ('mint', 'quick_mint', 'lazy_mint') THEN 1
      WHEN event_type = 'COLLECTION_UPDATE' AND operation = 'create' THEN 1
      WHEN event_type = 'LAZY_LISTING_UPDATE' AND operation = 'created' THEN 1
      ELSE 0
    END                                                         AS items_created,
    0                                                           AS items_sold,
    0::NUMERIC                                                  AS revenue_earned,
    0                                                           AS items_purchased,
    0::NUMERIC                                                  AS amount_spent,
    CASE WHEN event_type = 'COLLECTION_UPDATE' AND operation = 'create'
      THEN 1 ELSE 0 END                                         AS collections_created,
    block_height
  FROM scarces_events
  WHERE operation IN ('mint', 'quick_mint', 'lazy_mint', 'create', 'created')

  UNION ALL

  -- Sales activity belongs to seller_id for secondary flows and creator_id for
  -- primary collection/lazy-listing purchases.
  SELECT
    CASE
      WHEN operation = 'auction_settled' THEN NULLIF(seller_id, '')
      WHEN operation IN ('purchase', 'offer_accepted', 'collection_offer_accepted')
        AND NULLIF(seller_id, '') IS NOT NULL THEN NULLIF(seller_id, '')
      WHEN event_type = 'COLLECTION_UPDATE' AND operation = 'purchase'
        THEN NULLIF(creator_id, '')
      WHEN event_type = 'LAZY_LISTING_UPDATE' AND operation = 'purchased'
        THEN NULLIF(creator_id, '')
      ELSE NULL
    END                                                         AS account_id,
    0                                                           AS items_created,
    GREATEST(COALESCE(quantity, 1), 1)                           AS items_sold,
    COALESCE(NULLIF(creator_payment, '')::NUMERIC,
             NULLIF(revenue, '')::NUMERIC,
             NULLIF(price, '')::NUMERIC,
             NULLIF(amount, '')::NUMERIC,
             NULLIF(winning_bid, '')::NUMERIC,
             0)                                                  AS revenue_earned,
    0                                                           AS items_purchased,
    0::NUMERIC                                                  AS amount_spent,
    0                                                           AS collections_created,
    block_height
  FROM scarces_events
  WHERE operation IN ('purchase', 'purchased', 'offer_accepted',
                      'collection_offer_accepted', 'auction_settled')

  UNION ALL

  -- Purchase activity belongs to buyer_id, or winner_id for auctions.
  SELECT
    COALESCE(NULLIF(buyer_id, ''), NULLIF(winner_id, ''))        AS account_id,
    0                                                           AS items_created,
    0                                                           AS items_sold,
    0::NUMERIC                                                  AS revenue_earned,
    GREATEST(COALESCE(quantity, 1), 1)                           AS items_purchased,
    COALESCE(NULLIF(price, '')::NUMERIC,
             NULLIF(amount, '')::NUMERIC,
             NULLIF(winning_bid, '')::NUMERIC,
             0)                                                  AS amount_spent,
    0                                                           AS collections_created,
    block_height
  FROM scarces_events
  WHERE operation IN ('purchase', 'purchased', 'offer_accepted',
                      'collection_offer_accepted', 'auction_settled')
)
SELECT
  account_id,
  SUM(items_created)::BIGINT                                  AS items_created,
  SUM(items_sold)::BIGINT                                     AS items_sold,
  SUM(revenue_earned)                                         AS revenue_earned,
  SUM(items_purchased)::BIGINT                                AS items_purchased,
  SUM(amount_spent)                                           AS amount_spent,
  SUM(collections_created)::BIGINT                            AS collections_created,
  MAX(block_height)                                           AS last_scarces_block
FROM activity
WHERE account_id IS NOT NULL AND account_id != ''
GROUP BY account_id;

-- ────────────────────────────────────────────────────────────────────────────
-- 8. reputation_scores — composite reputation score per user (v1)
-- ────────────────────────────────────────────────────────────────────────────
-- Combines: weighted social graph × token commitment × content quality ×
--           consistency × scarces marketplace activity.
-- Depends on: standings_current, endorsements_current, standing_counts,
--             standing_out_counts, booster_state, leaderboard_rewards,
--             content_activity, scarces_activity, paid_support_inbound_events,
--             author_amplify_received, thread_replies, quotes,
--             reactions_current (scarce loves)
--
-- v1 formula:
--   issuer_weight(S) =
--     min(2.5, 1 + ln(1 + standing_with(S))/ln(21) + ln(1 + boost(S))/ln(11))
--     (prior from graph + boost only — no circular dependency on reputation)
--   edge_recency(ts) = max(0.2, exp(-age_days / 180))   -- 180d half-life floor
--   weighted_stands(T) = Σ issuer_weight(S) × mutual_mult × recency(S→T)
--     mutual_mult = 1.75 when S↔T mutual, else 1.0
--   weighted_endorsements(T) = Σ issuer_weight(I) × 0.55 × recency(I→T)
--   paid_inbound(T) = Σ_spender min(3.5, Σ_events issuer_weight × action_w
--                     × min(2.5, ln(1+SOCIAL)/ln(11)) × recency)
--     actions: support_profile 1.0, support_endorsement 0.85,
--              signal_profile 0.7, endorse_profile 0.7; exclude self
--   social_graph = weighted_stands + weighted_endorsements + paid_inbound
--   social       = 1 + ln(1 + social_graph)
--   commitment   = 1 + ln(1 + effective_boost / 1e18)
--                    + 0.35 × ln(1 + lock_months) / ln(49)
--   quality      = 1 + (avg_reactions / 12) × min(posts/8, 1)
--                    + ln(1 + unique_inbound_peers)/ln(21)
--                      × min(posts/8, 1) × 0.55
--                    + ln(1 + amplify_points)/ln(11)
--                      × min(posts/8, 1) × 0.35
--     amplify_points = capped boost_post inbound (self 0.25×, 180d recency)
--     unique_inbound_peers = distinct accounts that replied or quoted you
--   consistency  = 1 + 0.65×ln(1+recent_active_days)/ln(31)
--                    + 0.35×ln(1+active_days)/ln(91)
--   scarces      = 1 + ln(1 + items_created + items_sold) / 10
--                    + 0.4 × ln(1 + unique_scarce_fans) / ln(31)
--     unique_scarce_fans = distinct non-creator love fans across drops
--   reputation   = social × commitment × quality × consistency × scarces
--
-- Feed amplify heat (14d) stays separate from reputation amplify_points.
-- Raw standing / mutual / endorsement / paid-support / inbound-conversation /
-- scarce-fan / amplify counts stay as display columns.
-- rewards_earned is exposed for context but does not enter the product.
-- confidence_score estimates how much indexed evidence backs the rank.
-- ────────────────────────────────────────────────────────────────────────────

-- Drop dependents first so recreate applies cleanly on live databases.
-- Rank/score *tables* are dropped immediately before leaderboard_rank_store.sql
-- below — never here. A mid-file failure after those DROPs used to leave the
-- indexer unable to commit (refresh_leaderboard_stored_ranks → missing relation).
DROP VIEW IF EXISTS app_reputation CASCADE;
DROP VIEW IF EXISTS leaderboard_agent_features CASCADE;
DROP VIEW IF EXISTS reputation_scores CASCADE;
DROP VIEW IF EXISTS reputation_scores_calc CASCADE;

-- Stubs replaced by social_spend_schema_views.sql when social_spend_events exists.
-- Keeps leaderboard views installable before / without social-spend tables.
CREATE OR REPLACE VIEW paid_support_inbound_events AS
SELECT
  NULL::TEXT AS account_id,
  NULL::TEXT AS spender_id,
  NULL::BIGINT AS block_timestamp,
  0.0::NUMERIC AS action_weight,
  0.0::NUMERIC AS amount_social
WHERE false;

CREATE OR REPLACE VIEW author_amplify_received AS
SELECT
  NULL::TEXT AS account_id,
  0.0::NUMERIC AS amplify_points,
  0.0::NUMERIC AS amplify_social,
  0::BIGINT AS amplify_events
WHERE false;

CREATE VIEW reputation_scores AS
WITH issuer_priors AS (
  -- Non-circular issuer quality: incoming stands + boost only.
  SELECT
    a.account_id,
    LEAST(
      2.5,
      1.0
      + LN(1.0 + COALESCE(s.standing_with_count, 0)::NUMERIC) / LN(21.0)
      + LN(
          1.0 + COALESCE(live.effective_boost, '0')::NUMERIC / 1e18
        ) / LN(11.0)
    ) AS issuer_weight
  FROM (
    SELECT account_id FROM standing_counts
    UNION
    SELECT account_id FROM standing_out_counts
    UNION
    SELECT account_id FROM booster_state
    UNION
    SELECT issuer AS account_id FROM endorsements_current
    UNION
    SELECT account_id FROM standings_current
    UNION
    SELECT spender_id AS account_id
    FROM paid_support_inbound_events
    WHERE spender_id IS NOT NULL
      AND spender_id != ''
  ) a
  LEFT JOIN standing_counts s ON s.account_id = a.account_id
  LEFT JOIN leaderboard_boost live ON live.account_id = a.account_id
),
weighted_stands AS (
  SELECT
    st.target_account AS account_id,
    SUM(
      COALESCE(ip.issuer_weight, 1.0)
      * CASE WHEN rev.account_id IS NOT NULL THEN 1.75 ELSE 1.0 END
      * GREATEST(
          0.2,
          EXP(
            -GREATEST(
              0.0,
              EXTRACT(
                EPOCH FROM (
                  (NOW() AT TIME ZONE 'utc')
                  - TO_TIMESTAMP(st.block_timestamp / 1e9)
                )
              ) / 86400.0
            ) / 180.0
          )
        )
    )::NUMERIC AS weighted_standing
  FROM standings_current st
  LEFT JOIN issuer_priors ip ON ip.account_id = st.account_id
  LEFT JOIN standings_current rev
    ON rev.account_id = st.target_account
   AND rev.target_account = st.account_id
  WHERE st.target_account IS NOT NULL
    AND st.target_account != ''
  GROUP BY st.target_account
),
weighted_endorsements AS (
  SELECT
    e.target AS account_id,
    SUM(
      COALESCE(ip.issuer_weight, 1.0)
      * 0.55
      * GREATEST(
          0.2,
          EXP(
            -GREATEST(
              0.0,
              EXTRACT(
                EPOCH FROM (
                  (NOW() AT TIME ZONE 'utc')
                  - TO_TIMESTAMP(e.block_timestamp / 1e9)
                )
              ) / 86400.0
            ) / 180.0
          )
        )
    )::NUMERIC AS weighted_endorsement
  FROM endorsements_current e
  LEFT JOIN issuer_priors ip ON ip.account_id = e.issuer
  WHERE e.operation = 'set'
    AND e.target IS NOT NULL
    AND e.target != ''
  GROUP BY e.target
),
paid_support_spender AS (
  -- Cap each spender→recipient contribution so one wallet cannot dominate.
  SELECT
    pe.account_id,
    pe.spender_id,
    SUM(
      COALESCE(ip.issuer_weight, 1.0)
      * pe.action_weight
      * LEAST(2.5, LN(1.0 + GREATEST(pe.amount_social, 0)) / LN(11.0))
      * GREATEST(
          0.2,
          EXP(
            -GREATEST(
              0.0,
              EXTRACT(
                EPOCH FROM (
                  (NOW() AT TIME ZONE 'utc')
                  - TO_TIMESTAMP(pe.block_timestamp / 1e9)
                )
              ) / 86400.0
            ) / 180.0
          )
        )
    )::NUMERIC AS spender_points,
    SUM(pe.amount_social)::NUMERIC AS spender_social,
    COUNT(*)::BIGINT AS spender_events
  FROM paid_support_inbound_events pe
  LEFT JOIN issuer_priors ip ON ip.account_id = pe.spender_id
  WHERE pe.account_id IS NOT NULL
    AND pe.account_id != ''
    AND pe.account_id != pe.spender_id
    AND pe.action_weight > 0
  GROUP BY pe.account_id, pe.spender_id
),
weighted_paid_support AS (
  SELECT
    account_id,
    SUM(LEAST(3.5, spender_points))::NUMERIC AS weighted_paid_support,
    SUM(spender_social)::NUMERIC AS paid_support_social,
    SUM(spender_events)::BIGINT AS paid_support_events,
    COUNT(*)::BIGINT AS paid_support_spenders
  FROM paid_support_spender
  GROUP BY account_id
),
inbound_conversation AS (
  SELECT
    account_id,
    COUNT(DISTINCT peer)::BIGINT AS unique_inbound_peers,
    COUNT(*) FILTER (WHERE kind = 'reply')::BIGINT AS replies_received,
    COUNT(*) FILTER (WHERE kind = 'quote')::BIGINT AS quotes_received
  FROM (
    SELECT
      parent_author AS account_id,
      reply_author AS peer,
      'reply'::TEXT AS kind
    FROM thread_replies
    WHERE parent_author IS NOT NULL
      AND parent_author != ''
      AND reply_author IS NOT NULL
      AND reply_author != ''
      AND reply_author != parent_author
    UNION ALL
    SELECT
      ref_author AS account_id,
      quote_author AS peer,
      'quote'::TEXT AS kind
    FROM quotes
    WHERE ref_author IS NOT NULL
      AND ref_author != ''
      AND quote_author IS NOT NULL
      AND quote_author != ''
      AND quote_author != ref_author
  ) edges
  GROUP BY account_id
),
scarce_creator_fans AS (
  -- Distinct non-creator love fans across track + whole-drop loves.
  SELECT
    post_owner AS account_id,
    COUNT(DISTINCT account_id)::BIGINT AS unique_scarce_fans
  FROM (
    SELECT
      post_owner,
      account_id
    FROM reactions_current
    WHERE operation = 'set'
      AND reaction_kind = 'love'
      AND path LIKE '%/scarce/%/track/%'
      AND lower(account_id) IS DISTINCT FROM lower(post_owner)
    UNION
    SELECT
      post_owner,
      account_id
    FROM reactions_current
    WHERE operation = 'set'
      AND reaction_kind = 'love'
      AND path ~ '/scarce/[^/]+$'
      AND lower(account_id) IS DISTINCT FROM lower(post_owner)
  ) loves
  WHERE post_owner IS NOT NULL
    AND post_owner != ''
  GROUP BY post_owner
),
mutual_counts AS (
  SELECT
    account_id,
    COUNT(*)::BIGINT AS mutual_standing
  FROM mutual_standings_current
  GROUP BY account_id
),
endorsement_received AS (
  SELECT
    target AS account_id,
    COUNT(*)::BIGINT AS endorsements_received
  FROM endorsements_current
  WHERE operation = 'set'
    AND target IS NOT NULL
    AND target != ''
  GROUP BY target
),
accounts AS (
  SELECT account_id FROM standing_counts
  UNION
  SELECT account_id FROM standing_out_counts
  UNION
  SELECT account_id FROM booster_state
  UNION
  SELECT account_id FROM leaderboard_rewards
  UNION
  SELECT account_id FROM content_activity
  UNION
  SELECT account_id FROM scarces_activity
  UNION
  SELECT account_id FROM mutual_counts
  UNION
  SELECT account_id FROM endorsement_received
  UNION
  SELECT account_id FROM weighted_stands
  UNION
  SELECT account_id FROM weighted_endorsements
  UNION
  SELECT account_id FROM weighted_paid_support
  UNION
  SELECT account_id FROM inbound_conversation
  UNION
  SELECT account_id FROM scarce_creator_fans
  UNION
  SELECT account_id FROM author_amplify_received
),
joined AS (
  SELECT
    a.account_id,
    COALESCE(s.standing_with_count, 0)                          AS standing_with,
    COALESCE(so.standing_with_others_count, 0)                  AS standing_out,
    COALESCE(mc.mutual_standing, 0)                             AS mutual_standing,
    COALESCE(er.endorsements_received, 0)                       AS endorsements_received,
    COALESCE(ws.weighted_standing, 0)                           AS weighted_standing,
    COALESCE(we.weighted_endorsement, 0)                        AS weighted_endorsement,
    COALESCE(ps.weighted_paid_support, 0)                       AS weighted_paid_support,
    COALESCE(ps.paid_support_social, 0)                         AS paid_support_social,
    COALESCE(ps.paid_support_events, 0)                         AS paid_support_events,
    COALESCE(ps.paid_support_spenders, 0)                       AS paid_support_spenders,
    COALESCE(ic.unique_inbound_peers, 0)                        AS unique_inbound_peers,
    COALESCE(ic.replies_received, 0)                            AS replies_received,
    COALESCE(ic.quotes_received, 0)                             AS quotes_received,
    COALESCE(sf.unique_scarce_fans, 0)                          AS unique_scarce_fans,
    COALESCE(ar.amplify_points, 0)                              AS amplify_points,
    COALESCE(ar.amplify_social, 0)                              AS amplify_social,
    COALESCE(ar.amplify_events, 0)                              AS amplify_events,
    COALESCE(live.effective_boost, '0')::NUMERIC / 1e18            AS boost,
    COALESCE(b.lock_months, 0)                                  AS lock_months,
    COALESCE(r.total_earned, 0) / 1e18                         AS rewards_earned,
    COALESCE(c.total_posts, 0)                                  AS total_posts,
    COALESCE(c.reply_count, 0)                                  AS reply_count,
    COALESCE(c.total_reactions_received, 0)                     AS reactions_received,
    COALESCE(c.avg_reactions_per_post, 0)                       AS avg_reactions,
    COALESCE(c.active_days, 0)                                  AS active_days,
    COALESCE(c.recent_active_days, 0)                           AS recent_active_days,
    COALESCE(c.unique_reply_targets, 0)                         AS unique_conversations,
    COALESCE(n.items_created, 0)                                AS scarces_created,
    COALESCE(n.items_sold, 0)                                   AS scarces_sold,
    COALESCE(n.revenue_earned, 0) / 1e24                        AS scarces_revenue_near,
    (
      COALESCE(ws.weighted_standing, 0)
      + COALESCE(we.weighted_endorsement, 0)
      + COALESCE(ps.weighted_paid_support, 0)
    )                                                           AS social_graph_points,
    LEAST(
      COALESCE(c.total_posts, 0)::NUMERIC / 8.0,
      1.0
    )                                                           AS quality_post_factor
  FROM accounts a
  LEFT JOIN standing_counts      s  ON s.account_id  = a.account_id
  LEFT JOIN standing_out_counts  so ON so.account_id = a.account_id
  LEFT JOIN mutual_counts        mc ON mc.account_id = a.account_id
  LEFT JOIN endorsement_received er ON er.account_id = a.account_id
  LEFT JOIN weighted_stands      ws ON ws.account_id = a.account_id
  LEFT JOIN weighted_endorsements we ON we.account_id = a.account_id
  LEFT JOIN weighted_paid_support ps ON ps.account_id = a.account_id
  LEFT JOIN inbound_conversation ic ON ic.account_id = a.account_id
  LEFT JOIN scarce_creator_fans  sf ON sf.account_id = a.account_id
  LEFT JOIN author_amplify_received ar ON ar.account_id = a.account_id
  LEFT JOIN booster_state        b  ON b.account_id  = a.account_id
  LEFT JOIN leaderboard_boost    live ON live.account_id = a.account_id
  LEFT JOIN leaderboard_rewards  r  ON r.account_id  = a.account_id
  LEFT JOIN content_activity     c  ON c.account_id  = a.account_id
  LEFT JOIN scarces_activity     n  ON n.account_id  = a.account_id
),
scored AS (
  SELECT
    joined.*,
    ROUND((1.0 + LN(1.0 + social_graph_points))::NUMERIC, 4)  AS social_score,
    ROUND((
      1.0
      + LN(1.0 + boost)
      + 0.35 * LN(1.0 + lock_months::NUMERIC) / LN(49.0)
    )::NUMERIC, 4)                                              AS commitment_score,
    ROUND((
      1.0
      + (avg_reactions::NUMERIC / 12.0) * quality_post_factor
      + (
          LN(1.0 + unique_inbound_peers::NUMERIC) / LN(21.0)
        ) * quality_post_factor * 0.55
      + (
          LN(1.0 + amplify_points) / LN(11.0)
        ) * quality_post_factor * 0.35
    )::NUMERIC, 4)                                              AS quality_score,
    ROUND((
      1.0
      + 0.65 * LN(1.0 + recent_active_days::NUMERIC) / LN(31.0)
      + 0.35 * LN(1.0 + active_days::NUMERIC) / LN(91.0)
    )::NUMERIC, 4)                                              AS consistency_score,
    ROUND((
      1.0
      + LN(1.0 + scarces_created::NUMERIC + scarces_sold::NUMERIC) / 10.0
      + 0.4 * LN(1.0 + unique_scarce_fans::NUMERIC) / LN(31.0)
    )::NUMERIC, 4)                                              AS scarces_score
  FROM joined
),
composite AS (
  SELECT
    scored.*,
    ROUND((
      social_score
      * commitment_score
      * quality_score
      * consistency_score
      * scarces_score
    )::NUMERIC, 4)                                              AS reputation,
    (
      COALESCE(standing_with, 0)
      + COALESCE(standing_out, 0)
      + COALESCE(total_posts, 0)
      + COALESCE(reply_count, 0)
      + COALESCE(reactions_received, 0)
      + COALESCE(scarces_created, 0)
      + COALESCE(scarces_sold, 0)
      + COALESCE(endorsements_received, 0)
      + COALESCE(paid_support_events, 0)
      + COALESCE(unique_inbound_peers, 0)
      + COALESCE(unique_scarce_fans, 0)
      + COALESCE(amplify_events, 0)
    )::NUMERIC                                                  AS evidence_points,
    (
      CASE WHEN COALESCE(standing_with, 0) + COALESCE(standing_out, 0) > 0 THEN 1 ELSE 0 END
      + CASE WHEN boost > 0 THEN 1 ELSE 0 END
      + CASE WHEN rewards_earned > 0 THEN 1 ELSE 0 END
      + CASE WHEN COALESCE(total_posts, 0) + COALESCE(reply_count, 0)
                  + COALESCE(reactions_received, 0)
                  + COALESCE(amplify_events, 0) > 0 THEN 1 ELSE 0 END
      + CASE WHEN COALESCE(scarces_created, 0) + COALESCE(scarces_sold, 0)
                  + COALESCE(scarces_revenue_near, 0)
                  + COALESCE(unique_scarce_fans, 0) > 0 THEN 1 ELSE 0 END
      + CASE WHEN COALESCE(endorsements_received, 0) > 0 THEN 1 ELSE 0 END
      + CASE WHEN COALESCE(paid_support_events, 0) > 0 THEN 1 ELSE 0 END
      + CASE WHEN COALESCE(unique_inbound_peers, 0) > 0 THEN 1 ELSE 0 END
    )                                                           AS signal_sources
  FROM scored
)
SELECT
  account_id,
  standing_with,
  standing_out,
  mutual_standing,
  endorsements_received,
  paid_support_social,
  paid_support_events,
  paid_support_spenders,
  unique_inbound_peers,
  replies_received,
  quotes_received,
  unique_scarce_fans,
  amplify_points,
  amplify_social,
  amplify_events,
  boost,
  lock_months,
  rewards_earned,
  total_posts,
  reply_count,
  reactions_received,
  avg_reactions,
  active_days,
  unique_conversations,
  scarces_created,
  scarces_sold,
  scarces_revenue_near,
  social_score,
  commitment_score,
  quality_score,
  consistency_score,
  scarces_score,
  reputation,
  ROUND((
    LEAST(LN(1 + GREATEST(evidence_points, 0)) / LN(101), 1.0) * 0.55
    + LEAST(active_days::NUMERIC / 14.0, 1.0) * 0.25
    + LEAST(signal_sources::NUMERIC / 5.0, 1.0) * 0.20
  )::NUMERIC, 4)                                                AS confidence_score,
  RANK() OVER (ORDER BY reputation DESC)                        AS rank
FROM composite;

-- Reads of the three boards use stored rank tables. The calc view above
-- stays the writer input; leaderboard_rank_store.sql points the public
-- names at those tables and refreshes them when a score changes.
-- Drop write tables only here, atomically before recreate — not at file top.
DROP TABLE IF EXISTS reputation_scores_current;
DROP TABLE IF EXISTS leaderboard_influence_rank;
DROP TABLE IF EXISTS leaderboard_rewards_current;
\ir leaderboard_rank_store.sql

-- ────────────────────────────────────────────────────────────────────────────
-- 9. leaderboard_agent_features — deterministic rank-consumer signals
-- ────────────────────────────────────────────────────────────────────────────
-- Machine-readable inputs for agents, ranking explainers, and moderation review.
-- These are indexed-data heuristics, not identity, fraud, or quality judgments.
-- ────────────────────────────────────────────────────────────────────────────

CREATE OR REPLACE VIEW leaderboard_agent_features AS
WITH base AS (
  SELECT
    rs.account_id,
    rs.rank,
    rs.reputation,
    rs.social_score,
    rs.commitment_score,
    rs.quality_score,
    rs.consistency_score,
    rs.scarces_score,
    rs.standing_with,
    rs.standing_out,
    rs.mutual_standing,
    rs.endorsements_received,
    rs.paid_support_social,
    rs.paid_support_events,
    rs.paid_support_spenders,
    rs.unique_inbound_peers,
    rs.replies_received,
    rs.quotes_received,
    rs.unique_scarce_fans,
    rs.amplify_points,
    rs.amplify_social,
    rs.amplify_events,
    rs.boost,
    rs.lock_months,
    rs.rewards_earned,
    rs.total_posts,
    rs.reply_count,
    rs.reactions_received,
    rs.avg_reactions,
    rs.active_days,
    rs.unique_conversations,
    rs.scarces_created,
    rs.scarces_sold,
    rs.scarces_revenue_near,
    GREATEST(
      COALESCE(c.last_post_block, 0),
      COALESCE(n.last_scarces_block, 0),
      COALESCE(lr.last_credit_block, 0),
      COALESCE(b.last_event_block, 0)
    )                                                           AS last_activity_block,
    (
      COALESCE(rs.standing_with, 0)
      + COALESCE(rs.standing_out, 0)
      + COALESCE(rs.total_posts, 0)
      + COALESCE(rs.reply_count, 0)
      + COALESCE(rs.reactions_received, 0)
      + COALESCE(rs.scarces_created, 0)
      + COALESCE(rs.scarces_sold, 0)
      + COALESCE(rs.endorsements_received, 0)
      + COALESCE(rs.paid_support_events, 0)
      + COALESCE(rs.unique_inbound_peers, 0)
      + COALESCE(rs.unique_scarce_fans, 0)
      + COALESCE(rs.amplify_events, 0)
      + COALESCE(lr.credit_count, 0)
    )::NUMERIC                                                 AS evidence_points,
    (
      CASE WHEN COALESCE(rs.standing_with, 0) + COALESCE(rs.standing_out, 0) > 0 THEN 1 ELSE 0 END
      + CASE WHEN COALESCE(rs.boost, 0) > 0 THEN 1 ELSE 0 END
      + CASE WHEN COALESCE(rs.rewards_earned, 0) > 0 THEN 1 ELSE 0 END
      + CASE WHEN COALESCE(rs.total_posts, 0) + COALESCE(rs.reply_count, 0)
                  + COALESCE(rs.reactions_received, 0)
                  + COALESCE(rs.amplify_events, 0) > 0 THEN 1 ELSE 0 END
      + CASE WHEN COALESCE(rs.scarces_created, 0) + COALESCE(rs.scarces_sold, 0)
                  + COALESCE(rs.scarces_revenue_near, 0)
                  + COALESCE(rs.unique_scarce_fans, 0) > 0 THEN 1 ELSE 0 END
      + CASE WHEN COALESCE(rs.endorsements_received, 0) > 0 THEN 1 ELSE 0 END
      + CASE WHEN COALESCE(rs.paid_support_events, 0) > 0 THEN 1 ELSE 0 END
      + CASE WHEN COALESCE(rs.unique_inbound_peers, 0) > 0 THEN 1 ELSE 0 END
    )                                                           AS signal_sources
  FROM reputation_scores rs
  LEFT JOIN content_activity   c  ON c.account_id  = rs.account_id
  LEFT JOIN scarces_activity   n  ON n.account_id  = rs.account_id
  LEFT JOIN leaderboard_rewards lr ON lr.account_id = rs.account_id
  LEFT JOIN booster_state      b  ON b.account_id  = rs.account_id
), scored AS (
  SELECT
    base.*,
    CASE
      WHEN social_score >= commitment_score
       AND social_score >= quality_score
       AND social_score >= consistency_score
       AND social_score >= scarces_score THEN 'social'
      WHEN commitment_score >= quality_score
       AND commitment_score >= consistency_score
       AND commitment_score >= scarces_score THEN 'commitment'
      WHEN quality_score >= consistency_score
       AND quality_score >= scarces_score THEN 'quality'
      WHEN consistency_score >= scarces_score THEN 'consistency'
      ELSE 'scarces'
    END                                                         AS primary_signal,
    ROUND((
      LEAST(LN(1 + GREATEST(evidence_points, 0)) / LN(101), 1.0) * 0.55
      + LEAST(COALESCE(active_days, 0)::NUMERIC / 14.0, 1.0) * 0.25
      + LEAST(COALESCE(signal_sources, 0)::NUMERIC / 5.0, 1.0) * 0.20
    )::NUMERIC, 4)                                             AS confidence_score,
    ARRAY_REMOVE(ARRAY[
      CASE WHEN evidence_points < 5 THEN 'low_evidence' END,
      CASE WHEN total_posts >= 10 AND active_days <= 1 THEN 'burst_content' END,
      CASE WHEN total_posts <= 2 AND reactions_received >= 25 THEN 'thin_content_high_engagement' END,
      CASE WHEN boost > 0 AND total_posts = 0 AND rewards_earned = 0
             AND scarces_created = 0 AND scarces_sold = 0 THEN 'boost_only' END,
      CASE WHEN standing_with >= 20 AND standing_out = 0 THEN 'one_way_social_signal' END,
      CASE WHEN scarces_created + scarces_sold > 0 AND total_posts = 0
             AND rewards_earned = 0 THEN 'marketplace_only' END
    ], NULL)                                                    AS review_flags
  FROM base
)
SELECT
  account_id,
  rank,
  reputation,
  primary_signal,
  confidence_score,
  CASE WHEN CARDINALITY(review_flags) > 0 THEN 'review' ELSE 'ok' END
                                                                AS review_status,
  review_flags,
  signal_sources,
  evidence_points,
  last_activity_block,
  social_score,
  commitment_score,
  quality_score,
  consistency_score,
  scarces_score,
  standing_with,
  standing_out,
  boost,
  lock_months,
  rewards_earned,
  total_posts,
  reply_count,
  reactions_received,
  avg_reactions,
  active_days,
  unique_conversations,
  scarces_created,
  scarces_sold,
  scarces_revenue_near,
  jsonb_build_object(
    'schema_version', 'leaderboard_agent_features.v1',
    'score_kind', 'deterministic_indexed_signals',
    'rank', rank,
    'reputation', reputation,
    'primary_signal', primary_signal,
    'confidence_score', confidence_score,
    'review_status', CASE WHEN CARDINALITY(review_flags) > 0 THEN 'review' ELSE 'ok' END,
    'review_flags', review_flags,
    'inputs', jsonb_build_object(
      'social_score', social_score,
      'commitment_score', commitment_score,
      'quality_score', quality_score,
      'consistency_score', consistency_score,
      'scarces_score', scarces_score,
      'signal_sources', signal_sources,
      'evidence_points', evidence_points
    )
  )                                                             AS agent_context
FROM scored;

-- ────────────────────────────────────────────────────────────────────────────
-- 10. leaderboard_by_app — per-partner/dApp leaderboard
-- ────────────────────────────────────────────────────────────────────────────
-- Ranks users within each registered app by total rewards earned + actions.
-- Partners can query: WHERE app_id = 'my-app' ORDER BY rank
-- Depends on: rewards_schema.sql (rewards_events)
-- ────────────────────────────────────────────────────────────────────────────

CREATE OR REPLACE VIEW leaderboard_by_app AS
SELECT
  app_id,
  account_id,
  COUNT(*)                                                    AS action_count,
  SUM(amount::NUMERIC)                                        AS total_earned,
  COUNT(DISTINCT DATE(TO_TIMESTAMP(block_timestamp / 1e9)))   AS active_days,
  MIN(block_height)                                           AS first_block,
  MAX(block_height)                                           AS last_block,
  RANK() OVER (
    PARTITION BY app_id
    ORDER BY SUM(amount::NUMERIC) DESC
  )                                                           AS rank
FROM rewards_events
WHERE event_type = 'REWARD_CREDITED'
  AND app_id IS NOT NULL AND app_id != ''
  AND amount IS NOT NULL AND amount != ''
GROUP BY app_id, account_id;

-- ────────────────────────────────────────────────────────────────────────────
-- 11. leaderboard_by_group — per-community leaderboard
-- ────────────────────────────────────────────────────────────────────────────
-- Ranks users within each group by content contribution + engagement.
-- Community admins can query: WHERE group_id = 'my-group' ORDER BY rank
-- Depends on: posts_current (table), reaction_counts (view)
-- ────────────────────────────────────────────────────────────────────────────

CREATE OR REPLACE VIEW leaderboard_by_group AS
SELECT
  p.group_id,
  p.account_id,
  COUNT(*)                                                    AS post_count,
  COUNT(*) FILTER (WHERE p.parent_author IS NOT NULL
                     AND p.parent_author != '')                AS reply_count,
  COALESCE(SUM(rc.reaction_count), 0)                         AS reactions_received,
  ROUND(COALESCE(SUM(rc.reaction_count), 0)::NUMERIC
        / GREATEST(COUNT(*), 1), 2)                           AS avg_reactions,
  COUNT(DISTINCT DATE(TO_TIMESTAMP(p.block_timestamp / 1e9))) AS active_days,
  RANK() OVER (
    PARTITION BY p.group_id
    ORDER BY (
      -- Score: posts + 2x replies + reactions (replies weighted higher)
      COUNT(*) + COUNT(*) FILTER (WHERE p.parent_author IS NOT NULL
        AND p.parent_author != '') + COALESCE(SUM(rc.reaction_count), 0)
    ) DESC
  )                                                           AS rank
FROM posts_current p
LEFT JOIN reaction_counts rc
  ON rc.post_owner = p.account_id
 AND rc.post_path  = 'post/' || p.post_id
WHERE p.group_id IS NOT NULL AND p.group_id != ''
GROUP BY p.group_id, p.account_id;

-- ────────────────────────────────────────────────────────────────────────────
-- 12. app_reputation — per-partner/dApp aggregate reputation
-- ────────────────────────────────────────────────────────────────────────────
-- "Is this dApp healthy?" — user count, retention, total volume.
-- Depends on: rewards_schema.sql (rewards_events), reputation_scores
-- ────────────────────────────────────────────────────────────────────────────

CREATE OR REPLACE VIEW app_reputation AS
WITH app_events AS (
  SELECT
    app_id,
    account_id,
    amount::NUMERIC AS amount,
    DATE(TO_TIMESTAMP(block_timestamp / 1e9)) AS activity_date
  FROM rewards_events
  WHERE event_type = 'REWARD_CREDITED'
    AND app_id IS NOT NULL AND app_id != ''
    AND amount IS NOT NULL AND amount != ''
),
app_totals AS (
  SELECT
    app_id,
    SUM(amount) AS total_rewarded,
    COUNT(*) AS total_actions,
    COUNT(DISTINCT activity_date) AS active_days
  FROM app_events
  GROUP BY app_id
),
app_user_stats AS (
  SELECT
    app_id,
    account_id,
    COUNT(*) AS action_count,
    COUNT(DISTINCT activity_date) AS active_days
  FROM app_events
  GROUP BY app_id, account_id
)
SELECT
  aus.app_id,
  COUNT(*)                                                    AS total_users,
  at.total_rewarded,
  at.total_actions,
  at.active_days,
  COUNT(*) FILTER (WHERE aus.active_days >= 2)                AS returning_users,
  ROUND(AVG(rs.reputation), 4)                                AS avg_user_reputation,
  RANK() OVER (ORDER BY at.total_rewarded DESC)               AS rank
FROM app_user_stats aus
JOIN app_totals at ON at.app_id = aus.app_id
LEFT JOIN reputation_scores rs ON rs.account_id = aus.account_id
GROUP BY aus.app_id, at.total_rewarded, at.total_actions, at.active_days;

-- ────────────────────────────────────────────────────────────────────────────
-- 13. profile_discover — Discover soft-rank (reputation × confidence)
-- ────────────────────────────────────────────────────────────────────────────
-- Same discoverable rows as profile_search, ordered for empty-query Discover by
-- soft score so thin/low-confidence graphs don't dominate raw reputation.
-- Transparent leaderboard still ranks by reputation_scores.reputation alone.
-- Depends on: profile_search (core), reputation_scores (this file)
-- ────────────────────────────────────────────────────────────────────────────

CREATE OR REPLACE VIEW profile_discover AS
SELECT
  ps.account_id,
  ps.name,
  ps.bio,
  ps.avatar,
  ps.banner,
  ps.standing_count,
  ps.standing_with_count,
  ps.last_profile_block,
  ps.last_profile_timestamp,
  ps.last_activity_block,
  ps.search_text,
  ps.mutual_standing_count,
  ps.endorsements_received_count,
  ps.endorsements_given_count,
  ps.first_profile_timestamp,
  COALESCE(rs.reputation, 0)::NUMERIC                         AS reputation,
  COALESCE(rs.confidence_score, 0)::NUMERIC                    AS confidence_score,
  ROUND(
    (
      COALESCE(rs.reputation, 0) * COALESCE(rs.confidence_score, 0)
    )::NUMERIC,
    4
  )                                                           AS discover_score,
  ps.kind,
  ps.industry,
  ps.open_jobs_count,
  ps.offer_count,
  ps.page_config
FROM profile_search ps
LEFT JOIN reputation_scores rs ON rs.account_id = ps.account_id;

-- ────────────────────────────────────────────────────────────────────────────
-- Snapshot function — call daily to persist historical rankings
-- ────────────────────────────────────────────────────────────────────────────
-- Inserts today's top users into leaderboard_snapshots for trend analysis.
-- Idempotent: ON CONFLICT skips if already snapshotted today.
--
-- Example pg_cron (daily at midnight UTC):
--   SELECT cron.schedule('snapshot-leaderboard', '0 0 * * *',
--     $$SELECT snapshot_leaderboard()$$);
-- ────────────────────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION snapshot_leaderboard() RETURNS void AS $$
BEGIN
  INSERT INTO leaderboard_snapshots
    (snapshot_date, account_id, effective_boost, total_earned,
     total_claimed, composite_score, rank)
  SELECT
    CURRENT_DATE,
    rs.account_id,
    COALESCE(rs.boost * 1e18, 0),
    COALESCE(lr.total_earned, 0),
    COALESCE(lr.total_claimed, 0),
    rs.reputation,
    rs.rank
  FROM reputation_scores rs
  LEFT JOIN leaderboard_rewards lr ON lr.account_id = rs.account_id
  WHERE rs.rank <= 1000  -- Top 1000 per day
  ON CONFLICT (snapshot_date, account_id) DO NOTHING;
END;
$$ LANGUAGE plpgsql;
