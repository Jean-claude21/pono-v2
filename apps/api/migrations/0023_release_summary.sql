-- What a release changes, in the person's words (036): written by the agent when it proposes,
-- shown in the console and in the handover sheet. Never code, never a secret.
ALTER TABLE releases ADD COLUMN summary text CHECK (char_length(summary) <= 500);
