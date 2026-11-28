-- A release is not done when it merges: it is done when production serves it (034).
-- merged_sha: the commit the code host created when merging, the one production builds.
-- live: whether production was seen serving it ('checking' until a deploy of that commit is read).
ALTER TABLE releases ADD COLUMN merged_sha text;
ALTER TABLE releases ADD COLUMN live text CHECK (live IN ('checking', 'live', 'not_live'));
ALTER TABLE releases ADD COLUMN live_checked_at timestamptz;
