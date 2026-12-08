-- 094: a refused release carries the person's remark, so the agent fixes what was said.
ALTER TABLE releases ADD COLUMN decline_note text CHECK (decline_note IS NULL OR char_length(decline_note) <= 500);
