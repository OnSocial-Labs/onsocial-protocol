# Performance plan

Living plan. Anyone continuing locally or with another agent should know **what** to build next and **why**. The **how** lives in `.cursor/rules/`.

Tick a build-order item and the matching audit gaps in the same PR that finishes them.

## Goal

About **8/10 perceived performance** before launch.

- Every surface opens instantly from known data.
- The top of a screen never moves after the first frame.
- Chain or money actions still wait for confirmation.

## Build order

Status checked against `main` `f9061e8ea` (Dec 31, 2026) and open work.

1. **Merged** (`7fda7317`) — Profile instant-open foundation. #1065
2. **Merged** (`f9061e8e`) — One shared identity avatar app-wide. #1066: fixed 128/384 sizes, exact-URL cache, decode-then-swap, eager near the top.
3. **Merged** — Avatar look regression after #1066 (network map, portfolio ring). #1069
4. **Merged** (`e5eae4a6`) — Large profile instant-open PR covering the audit gaps below, including avatar-as-banner and cover mode, with end-to-end checks per entry point and layout variant asserting that nothing at the profile top moves after the first frame. The cover stays compatible with the later shared page-enter animation: no profile-specific entrance, cover-to-live swap in place, and the same face avatar seat on the cover and the live face. #1068
5. **Done (`cursor/launcher-pages-perf-5`)** — Launcher pages (Home, Messages, Drops, Activity, guild/DAO/hub lists): person-peek reuses `public-profile-face-seed`; touch author/peer preloading gated on `onPressIntent`; council marks travel with the profile face (`ProtocolNameTrailing` `softFill` opt-in on `portfolio-identity.tsx`, removed from feed/list fan-out); remaining lazy minor avatar lists + launcher mine cards eager near top; one shared page-enter expand + tapped-avatar FLIP morph over `--os-motion-appear` (plays once on tap while RSC/data load in background, silent cover-to-live swap, no cold-load replay, reduced motion = none); 4 launcher caches migrated to `createAppCache`.
6. **Not started** — Shared media image: drop/post artwork, covers, and thumbnails load through one shared component (fixed reused size rungs, shared cache, decode-then-swap, one loading look). Each surface keeps its current size, aspect ratio, crop, frame, and corner shape exactly; the host owns the frame, the component only owns loading. Before/after screenshots per surface are required.
7. **Not started** — Real-user timing (load, tap response, layout shift on real phones) plus a CI bundle budget.
8. **Done (`cursor/portfolio-arrival-and-unified-focus-in`)** — On-device saved public-data store (`public-profile-face-idb.ts`, IndexedDB, public face seeds only, bounded 300-entry 24h LRU) so repeat visits open instantly after a restart. Also closed portfolio cold-load & indexing gaps: React 19 `preload()` + pre-hydration hero/avatar reveal script, skipped duplicate cover-mode avatar/blur downloads, single batched Hasura SSR query (`load-portfolio-face-batch.ts`) + enriched `/api/profile/shell?face=1`, deduped `page/main` & `/api/offers`, batched `statsForAccounts` + Discover `page/main` + banner face seeding, 60s server TTL cache on `loadRallyRegistryServer`, and table-maintained `profile_faces_current` + partial dedup indexes in `indexers/chain-index`.
9. **Done in #1068** — Writing and About open instantly. An in-app tap paints the sheet on that turn from the public face seed or pending chrome.
10. **Not started** — Post/drop cold-chunk warming, only if still needed.
11. **Not started** — JavaScript cuts, including `sideEffects` in `@onsocial/ui`. Merging duplicates also shrinks code.
    - One loading block: about 191 distinct shimmer class names on `main` become one shared loading-block component with one shimmer. Each surface keeps its current size and shape.
    - One NEAR price formatter: about 16 separate price formatters (`formatPriceNear` is copied in `market-listing-row`, `market-owned-row`, `post-scarce-cta`, `portfolio-drop-row`) become one helper, so the same price never reads differently across screens.
    - One time helper: about 20 timestamp formatters (post, DM, market, notification, endorsement, door log, and others) become one helper with a few named styles, keeping each surface's current wording.

Suggested, not yet approved:

- **Done (`cursor/portfolio-arrival-and-unified-focus-in`)** — Public-only Edge CDN caching (`public, max-age=0, s-maxage=15, stale-while-revalidate=60`) on `/api/profile/shell`, `/api/offers`, and anonymous `/api/discover`, plus a 15s Next.js Data Cache on `loadPortfolioFaceBatch`. There is no public purge endpoint: a save can stay behind the edge TTL, and viewer, fresh, and failed reads stay `private, no-store`.
- **Done (`cursor/caching-stage1-discover-851e`)** — Discover Moving seed and the anonymous no-query first profiles page share a 15s Next.js Data Cache. `GET /api/discover/trending` serves that seed with the default public edge header. An anonymous free-text `/api/discover` read stays live and keeps today's public header. Failed `/api/discover` 502/503 responses send no Cache-Control. Only a null or degraded trending seed gets `private, no-store`.

## Decisions and rules

- Shared cache is `createAppCache`.
- Private DMs and drafts never go into the shared cache.
- The profile action row paints with the header. Own page first frame is the owner row, known amounts, Rally, Play, and the book. Play and the book paint on that first frame when the pin and hold are known. The dock pill paints Activity, You, and Compose on that same first frame when the wallet hint is known. On your own page, the Activity seat stays when the owner mark is already known. Visitor Message stays on the row. Mute it only when that person cannot receive. Message never paints on your own page.
- The cover paints the known account id on the first frame. Membership marks soft-fill beside that id and do not move it. The cover-to-live swap keeps a painted mark.
- Portfolio resize snaps with the window. Mood ease stays on color, wash, and type.
- Avatars are reused, never loaded differently per page.
- One clean implementation without legacy paths (no users yet).
- "Uncancellable" wording stays.

## Profile audit

Source: code audit of `main` `7fda7317` on Dec 31, 2026, plus the earlier production phone trace on that SHA. Production was not re-opened in that pass. #1066 was not on `main` then; it has since merged and did not close these 25 gaps. #1068 ticks the gaps it closes.

The five-item plan is not enough to land this once. On that SHA the cover still guesses layout, drops the handoff before images decode, and most entry points never seed the fields the face needs.

#1066 covers face and list avatar shimmer, fade, fixed 128/384 rungs, eager face avatar, and reuse of a cached list photo. It does not cover cover width, seed fields, `avatarMode` / `heroSource`, banner or video hero, counts, About/Writing, gestures, the fill/RSC race, or the shelf.

### Gaps

Mark an item **fixed** in the same PR that closes it.

1. **Fixed · High** — Cover shrink-wraps to a narrow column, then the server face jumps to full width. Where: `profile-place-face.tsx`, `globals.css`. Fix: give the cover wrapper `width: 100%`.
2. **Fixed · High** — Cover hardcodes `committedAvatarMode="standard"` and falls back to `heroSource: 'none'` when `bannerMedia` is missing. Cover mode is taller (`min(48svh, 26rem)` vs `min(34svh, 17rem)`). Where: `profile-place-face.tsx`, `globals.css`, seed type `public-profile-face-seed.ts`. Fix: store `avatarMode` and `heroSource`. If either is unknown, keep the reserved hero band and do not paint standard/none.
3. **Fixed · High** — Cover drops when the server identity exists and the client fill has settled, even if banner or avatar is still blank. Earlier trace: peek swap flashed empty media. Where: `profile-place-open.ts`, `profile-place-host.tsx`. Fix: hold the cover until the server hero and face avatar have decoded, or keep one face mounted.
4. **Fixed · High** — Cover waits for its own `/api/profile/shell` and `page/main` fill even when the RSC face is already in the tree. Earlier cold Home cover stayed up past 1.3s. Where: `profile-place-face.tsx`, `profile-place-open.ts`. Fix: drop the settled gate. Let the RSC win. Use fill only when the seed is still thin.
5. **Fixed · High** — Home, post sheet, quotes, notifications, leaderboard, DAO/guild/hub rows, Messages, network, and search seed name/avatar/bio/kind at most. Banner, links, counts, mood, industry, about, tags, rank, `avatarMode`, and `heroSource` are missing. Where: `use-post-author-profiles.ts`, `profile-row-entity.ts`, `dm-peer-face.ts`, `person-peek-sheet.tsx`, `portfolio-account-face.tsx`. Fix: seed every field the list already has. For the rest, prefetch `/api/profile/shell?face=1` and `page/main` on the 70ms press, and do not guess.
6. **Fixed · High** — Standing enrichment writes missing stats as `0`. The row is then "ready", the seed marks counts known, and `PortfolioSignalsShell` returns null. Earlier Standing cover had no counts seat; the server face then inserted them. Where: `profile-social-server.ts`, `profile-list-display.ts`, `public-profile-face-seed.ts`, `portfolio-signals-shell.tsx`. Fix: leave missing stats undefined. Do not mark counts known from a defaulted zero. Keep the reserved seat until real signals arrive. Enriching the standing payload is the better source fix; the reserved seat is still required.
7. **Fixed · High** — Server seed omits `avatarMode`, location, industry, about, lead, tags, photos, offers, and rank. A repeat open still lacks About, org line, and rank. Where: `portfolio-account-face.tsx`, `profile-place-face.tsx`, `public-profile-face-seed.ts`. Fix: write the full public face, including `avatarMode` and reputation rank, on every settled visit.
8. **Fixed · High** — Hard load and refresh have no route `loading.tsx`. First HTML can paint the face before banner and avatar decode. Back/forward into a profile is this same path; `popstate` closes the cover. Where: `app/[accountId]/page.tsx`, `portfolio-account-face.tsx`, `portfolio-hero-top.tsx`, `portfolio-identity.tsx`, `profile-place-host.tsx`. Fix: emit React 19 `preload()` links for the hero (and face avatar outside cover mode), reveal decoded SSR hero/avatar pre-hydration via inline script without waiting for React hydration, skip hidden cover-mode avatar and duplicate hero blur fetches, and keep reserved seats until decode.
9. **Fixed · Med** — Cold Home cover paints protocol mood, then fill or the server face swaps mood, handle prefix, and fonts. Mood faces that are not preloaded can swap again (`space-grotesk` and the other mood faces use `preload: false`). Where: `profile-place-face.tsx`, `fonts/index.ts`. Fix: do not paint a mood until `moodId` is known. Reserve the identity block.
10. **Fixed · Med** — About, Writing, offers, and membership marks arrive after the face. Cover passes `articlePresence` as unknown, so Writing stays hidden, then the server face can add About · Writing. Offers refetch on the cover because `offersKnown` is false. Marks start empty and refill. Where: `portfolio-identity.tsx`, `portfolio-depth-links.tsx`, `globals.css`, `portfolio-offers-line.tsx`, `protocol-name-trailing.tsx`. Fix: seed article presence, offers, and memberships; place About · Writing below signals and links and omit the row when both doors are absent so sparse profiles keep no empty hole and counts above never move.
11. **Fixed · Med** — Signed-in cover can paint gestures from local storage, but it does not pass the cookie wallet hint, offers, or owner marks seed. The server face remounts that row. Signed-out person faces correctly omit gestures. Where: `profile-place-face.tsx`, `portfolio-identity-gestures.tsx`, `portfolio-account-face.tsx`. Fix: pass the same wallet hint and known relationship the server face uses. Keep the gesture seat height stable. Own-page first paint also seeds Boost amount, Rally, and song and book pins. Visitor Message stays on the row.
12. **Fixed · Med** — Cover mounts `PortfolioShellRoot` with empty config, which starts a second `page/main` fetch beside the cover fill and the RSC. Where: `portfolio-shell-root.tsx`, `profile-place-face.tsx`. Fix: one config read. Pass it into the cover.
13. **Fixed · Med** — Intent prefetch only warms the RSC, and only after a 70ms touch hold or 100ms hover. It does not warm shell, page config, banner, or avatar. Where: `intent-prefetch-host.tsx`, `press-intent.ts`. Fix: on that same intent, prefetch shell, `page/main`, and the hero/avatar URLs the seed already knows.
14. **Fixed · Med** — Face cache: max 400, stale 60s, idle 5 min. Relationship cache TTL 60s. Owner marks stale 30s. After idle expiry the next open is a cold thin cover again. Where: `public-profile-face-seed.ts`, `app-cache.ts`, `viewer-relationship-cache.ts`, `owner-payout-marks-cache.ts`. Fix: keep a settled face for the session idle window, and refresh in the background after 60s.
15. **Fixed · Med** — Banner and avatar-as-banner request 1080/1920. Video uses a 1080 poster and autoplays. Lists request the list avatar. The current face requests 128, then srcset 128/384, and can fall through to the original. Hero decode is outside the avatar seat. Where: `portfolio-hero-top.tsx`, `portfolio-identity.tsx`. Fix: decode the hero URL the layout will actually show, including the 384/1080 avatar when it is the hero.
16. **Fixed · Med** — Cover omits the deferred shelf. Posts, drops, and collections fill in under the face after the swap. The shelf Suspense fallback is `null`. Where: `profile-place-face.tsx`, `portfolio-shell-root.tsx`, `portfolio-deferred-shelf.tsx`. Fix: reserve the shelf seat. Let posts fill that seat. Do not insert the shelf from zero height.
17. **Fixed · Med** — Signals reserved seat is shorter than a populated metrics row, and a known all-zero face correctly hides the row. A wrong known-zero is what jumps. Where: `globals.css`, `app-portfolio-face.mdc`. Fix: match the reserved seat to the real metrics row. Hide the row only when counts are known and all zero.
18. **Fixed · Med** — Slow fill marks the cover settled and leaves the thin face up. There is no cover timeout. Offline navigation uses the service worker HTML path; API fills are not cached. Where: `profile-place-face.tsx`, `public/sw.js`. Fix: keep the reserved face. If the RSC fails, show the existing account error. Do not uncover a half face.
19. **Fixed · Low** — Banner height animates for 450ms. No reduced-motion rule turns that height transition off. Where: `globals.css`. Fix: skip the hero height transition when layout is correcting, and when reduced motion is on.
20. **Fixed · Low** — Link icons return null when links are unknown, then appear after fill. Link images have no reserved row on the cover. Where: `portfolio-links.tsx`, `profile-place-face.tsx`. Fix: reserve the links row when links are unknown.
21. **Fixed · Low** — Discover catalog people rows and leaderboard rows open the cover from a thin author seed. Discover profile rows are richer and already seed counts, mood, and industry. Where: `discover-catalog-results.tsx`, `leaderboard-sheet.tsx`, `profile-social-list-row.tsx`. Fix: seed catalog and leaderboard rows through the same list-account writer, including counts when the payload has them. Catalog people keep the Discover profile fields, and a press seeds that row before the cover opens. A leaderboard press writes the same reputation row, including counts.
22. **Fixed · Low** — Protocol pair pages render two faces. The cover paints one. The swap can add the pair chrome. Where: `app/[accountId]/page.tsx`. Fix: cover the pair with the same reserved face, or hold the cover until the pair is in the tree.
23. **Fixed · Low** — Existing end-to-end checks only confirm that the cover shows a name, avatar, and gesture row. They do not assert width, layout mode, counts, or layout shift. Where: `e2e/profile-instant-open.spec.ts`. Fix: add the entry-point and layout-shift specs in the proof list below.
24. **Fixed · Low** — Light/dark uses the document theme tokens, so the cover should not flash a second theme. Wrong mood is the theme flash. Not rechecked in the browser in that pass. Where: `profile-place-layer` uses `var(--bg)` in `globals.css`. Fix: keep the document theme. Do not invent a cover theme.
25. **Fixed · Low** — Scroll restore on Back was not measured in that pass. The cover is `position: fixed; inset: 0`. Dock and safe-area live on the portfolio frame. Where: `globals.css`, `home-feed.tsx`, `use-list-scroll-restore.ts`. Fix: after the face swap, assert the underlay scroll position is unchanged. Hardened in the unified dock-back pass so `home-feed.tsx` persists live `scrollTop` + visible row anchor in `useLayoutEffect` cleanup (before DOM detach), updates `memory.landed` after restore settles, restores anchor on storage hydration, and holds anchor on both Hot and Recent head merges.

### Fix plan

Ship this as **one PR** (build-order item 4). The width, seed, layout mode, handoff, and decode gate interact; splitting them leaves a face that still jumps. One face tree, one seed writer, one reveal gate.

1. Full-width cover wrapper.
2. Extend the face seed with `avatarMode`, `heroSource`, location, industry, about, lead, tags, photo count, offers, article presence, memberships, and reputation rank. Write those fields from the settled server face.
3. Every entry point writes every field its payload already has: feed and post sheet, quotes, Standing, Discover people and catalog, search, Messages peer, notifications, leaderboard, DAO/guild/hub rows, network, peek, launcher Page. Do not invent banner, links, or layout mode on a thin row.
4. On the 70ms press, prefetch RSC, shell `face=1`, `page/main`, and the known hero/avatar URLs.
5. Cover paints only known layout. Unknown hero, mood, counts, links, About, and gestures keep reserved seats. Never default `avatarMode` to standard or `heroSource` to none.
6. Standing: missing stats stay missing. Reserved counts seat matches the real row. Hide the row only when counts are known and zero.
7. Reveal the server face only when its layout matches the cover and the hero plus face avatar have decoded. Prefer keeping one face mounted and swapping data in place. If the cover stays, do not wait on the client fill once the RSC face is ready.
8. Hard load, refresh, and Back use the same reserved seats and decode gate. No route skeleton.
9. Shelf, posts, drops, and collections fill a reserved seat under the face. One shimmer. No replayed entry animation. `OsRouteSettle` is not on this path today.
10. Slow or failed RSC keeps the reserved cover, then the existing error. No timeout that uncovers a partial face.

**Proof.** End-to-end checks, phone width, layout-shift assertion on the face top (`CLS` of banner, avatar, name, counts, action row = 0 after the first cover frame):

- Entry: Home author cold and repeat, post sheet author, quote author, Standing row, Discover person, Discover catalog person, search submit, Messages peer, notification actor, leaderboard row, DAO member, guild member, hub roster, network subject, peek Visit, launcher Page.
- Layout: standard, no banner, banner image, banner video, avatar-as-banner, cover mode, custom mood, links with images/lines/notes, org industry line, DAO face, own profile signed in, other profile signed in and signed out.
- Paths: hard load, refresh, Back into a profile.
- Also: held RSC, failed shell, reduced motion, light and dark.

Unit tests: seed merge does not treat missing standing stats as known zeros; cover does not default avatar mode or hero source; reveal waits for decode; server seed writes `avatarMode`.

## Mobile direction

Not started.

- No web wrapper on either phone platform. The installable web app covers early users.
- Once the web version is steady: first a testnet spike that proves signing on a phone without the web wallet (consider the existing passkey signer work), signing in and making one post.
- If the spike passes, build one cross-platform native app as `packages/onsocial-mobile` in the monorepo. It shares sdk/rpc/helpers and a new design-tokens package, with its own native UI kit. Performance patterns from this plan (shared cache, one avatar and media component, decode-then-swap) carry over.

## How to continue

1. Run `@app-audit-protocol` on the next screen in the build order.
2. Build that item.
3. Tick the item and any closed gaps in this file in the same PR.
