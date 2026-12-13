-- 138 (D-143): a release names the plan tasks it finishes; once it reaches production they are
-- accepted and their issues closed, so the roadmap, the summary and « on en est où ? » follow what
-- is live. Existing tables keep their policies (0017, 0045): new columns and a new default only.
ALTER TABLE releases ADD COLUMN tasks integer[];

-- 138: the person's word in their chat releases, like a click in the console (D-143). On by default;
-- the person can still close it in Permissions. The table forces its policy on the owner too
-- (0027): it is lifted for this one update across organizations, then forced again.
ALTER TABLE org_settings ALTER COLUMN chat_release SET DEFAULT true;
ALTER TABLE org_settings NO FORCE ROW LEVEL SECURITY;
UPDATE org_settings SET chat_release = true;
ALTER TABLE org_settings FORCE ROW LEVEL SECURITY;
