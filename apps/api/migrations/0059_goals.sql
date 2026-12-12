-- 126: numeric goals. A goal is a measure of the catalogue, on one project, a target to reach (at
-- least, or at most) by a date. Pono reads it once a day: where it started, where it is, so the
-- progress shows. The last reading lives on the row; the journal keeps the day it was reached.
CREATE TABLE goals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  project_id uuid NOT NULL REFERENCES projects (id) ON DELETE CASCADE,
  measure text NOT NULL CHECK (measure ~ '^[a-z][a-z0-9_]*\.[a-z0-9_]+$'),
  direction text NOT NULL CHECK (direction IN ('at_least', 'at_most')),
  target numeric NOT NULL,
  window_days integer NOT NULL CHECK (window_days BETWEEN 1 AND 90),
  starts_on date NOT NULL,
  due_on date NOT NULL CHECK (due_on > starts_on),
  start_value numeric,
  last_value numeric,
  last_read_at timestamptz,
  reached_at timestamptz,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX goals_by_project ON goals (organization_id, project_id, due_on);
ALTER TABLE goals ENABLE ROW LEVEL SECURITY;
ALTER TABLE goals FORCE ROW LEVEL SECURITY;
CREATE POLICY goals_isolation ON goals
  USING (organization_id = pono_current_organization())
  WITH CHECK (organization_id = pono_current_organization());
GRANT SELECT, INSERT, UPDATE, DELETE ON goals TO pono_app;
