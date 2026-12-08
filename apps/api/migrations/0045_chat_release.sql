-- 087 (D-093): the person may let a connected chat validate or decline a waiting release. Off by
-- default; only the console changes it. The release guards stay the same either way.
ALTER TABLE org_settings ADD COLUMN chat_release boolean NOT NULL DEFAULT false;
