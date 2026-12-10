-- 105: a project may release through a staging branch first (dev → staging → production), and each
-- release remembers the branch it goes into. RLS of both tables is unchanged.
ALTER TABLE projects ADD COLUMN release_branch text
  CHECK (release_branch IS NULL OR release_branch ~ '^[A-Za-z0-9._/-]{1,100}$');
ALTER TABLE releases ADD COLUMN base text
  CHECK (base IS NULL OR char_length(base) <= 100);
