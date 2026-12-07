-- Planning a task (075, D-081): when the agent may take it, by when, after what, in which window,
-- and its place in the person's order. The task itself stays the code host's issue.

CREATE TABLE task_plans (
  organization_id uuid NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  project_id uuid NOT NULL REFERENCES projects (id) ON DELETE CASCADE,
  number integer NOT NULL CHECK (number > 0),
  -- The issue's title when the plan was set, for the alerts read from the database only.
  title text NOT NULL DEFAULT '' CHECK (length(title) <= 200),
  not_before date,
  period_start date,
  period_end date CHECK (period_end IS NULL OR period_start IS NULL OR period_end >= period_start),
  due date,
  after integer[] NOT NULL DEFAULT '{}' CHECK (cardinality(after) <= 20),
  window_id uuid REFERENCES windows (id) ON DELETE SET NULL,
  position integer CHECK (position BETWEEN 1 AND 100000),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (project_id, number)
);
CREATE INDEX task_plans_org_due ON task_plans (organization_id, due) WHERE due IS NOT NULL;
ALTER TABLE task_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE task_plans FORCE ROW LEVEL SECURITY;
CREATE POLICY task_plans_isolation ON task_plans
  USING (organization_id = pono_current_organization())
  WITH CHECK (organization_id = pono_current_organization());
GRANT SELECT, INSERT, UPDATE, DELETE ON task_plans TO pono_app;
