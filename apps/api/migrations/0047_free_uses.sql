-- Free uses (092, D-098): the person writes their own use (« Suivi du temps », « Analytics »), its
-- tool and, if they want, one instruction the agent reads with it. The eight uses Pono knows stay
-- as suggestions. A use is a slug; the person's own wording is its label.

ALTER TABLE tool_choices DROP CONSTRAINT tool_choices_usage_check;
ALTER TABLE tool_choices
  ADD CONSTRAINT tool_choices_usage_check CHECK (usage ~ '^[a-z0-9][a-z0-9-]{0,39}$'),
  ADD COLUMN label text CHECK (label IS NULL OR length(label) BETWEEN 1 AND 60),
  ADD COLUMN note text CHECK (note IS NULL OR length(note) BETWEEN 1 AND 600);
