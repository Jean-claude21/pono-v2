-- The morning summary and quiet hours (057, D-067): when the person wants to hear from Pono.
ALTER TABLE org_settings
  ADD COLUMN summary boolean NOT NULL DEFAULT true,
  ADD COLUMN summary_hour smallint NOT NULL DEFAULT 8 CHECK (summary_hour BETWEEN 0 AND 23),
  -- The person's time zone, as their browser names it (« Africa/Abidjan »); none: UTC.
  ADD COLUMN timezone text CHECK (length(timezone) <= 64),
  ADD COLUMN last_summary_at timestamptz;

-- What the task was, kept when the routine takes it, so the summary names it without asking GitHub.
ALTER TABLE task_runs ADD COLUMN title text CHECK (length(title) <= 200);
