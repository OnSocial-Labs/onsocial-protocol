-- quotedPost / quotedRefPost are jsonb. Hasura stringify does not rewrite
-- numbers nested inside jsonb, so bigint clocks and counts were stored as
-- JSON numbers and lost precision above 2^53. Cast those keys to text.
-- Body also lives in core_schema_views.sql (reapplied on sink deploy).

CREATE OR REPLACE FUNCTION post_feed_shell(
  account_id text,
  post_id text,
  value text,
  block_height bigint,
  block_timestamp bigint,
  receipt_id text,
  parent_path text,
  parent_author text,
  parent_type text,
  ref_path text,
  ref_author text,
  ref_type text,
  channel text,
  kind text,
  audiences text,
  group_id text,
  is_group_content boolean,
  root_path text,
  root_author text,
  author_name text,
  author_avatar text,
  group_name text,
  reply_count bigint,
  quote_count bigint,
  repost_count bigint,
  reaction_count bigint,
  amplify_count bigint DEFAULT NULL
) RETURNS jsonb
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT CASE
    WHEN account_id IS NULL OR post_id IS NULL THEN NULL
    ELSE jsonb_build_object(
      'accountId', account_id,
      'postId', post_id,
      'value', value,
      'blockHeight', block_height::text,
      'blockTimestamp', block_timestamp::text,
      'receiptId', receipt_id,
      'parentPath', parent_path,
      'parentAuthor', parent_author,
      'parentType', parent_type,
      'refPath', ref_path,
      'refAuthor', ref_author,
      'refType', ref_type,
      'channel', channel,
      'kind', kind,
      'audiences', audiences,
      'groupId', group_id,
      'isGroupContent', is_group_content,
      'rootPath', root_path,
      'rootAuthor', root_author,
      'authorName', author_name,
      'authorAvatar', author_avatar,
      'groupName', group_name,
      'replyCount', reply_count::text,
      'quoteCount', quote_count::text,
      'repostCount', repost_count::text,
      'reactionCount', reaction_count::text,
      'amplifyCount', amplify_count::text
    )
  END
$$;
