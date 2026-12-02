-- Tasks and the night routine (056, D-066). The tasks themselves are the project's code-host issues
-- labelled « pono » (the person sees and edits them there); Pono keeps only how their execution went.

CREATE TABLE task_runs (
  organization_id uuid NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  project_id uuid NOT NULL REFERENCES projects (id) ON DELETE CASCADE,
  -- The issue's number at the code host.
  number integer NOT NULL CHECK (number > 0),
  -- Where the task came from: « person », « chat », or the assistant's other source (« linear »…).
  source text NOT NULL DEFAULT 'person' CHECK (length(source) BETWEEN 1 AND 60),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  -- When the routine last took it: one task per project per night.
  claimed_at timestamptz,
  last_outcome text CHECK (last_outcome IN ('done', 'failed', 'blocked')),
  last_note text CHECK (length(last_note) <= 2000),
  last_attempt_at timestamptz,
  -- Given back to the person (blocked, or out of attempts): the routine leaves it alone.
  handed_back boolean NOT NULL DEFAULT false,
  PRIMARY KEY (project_id, number)
);
CREATE INDEX task_runs_org ON task_runs (organization_id, claimed_at);
ALTER TABLE task_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE task_runs FORCE ROW LEVEL SECURITY;
CREATE POLICY task_runs_isolation ON task_runs
  USING (organization_id = pono_current_organization())
  WITH CHECK (organization_id = pono_current_organization());
GRANT SELECT, INSERT, UPDATE, DELETE ON task_runs TO pono_app;

-- New signals: a security alert from the code host, a task handed back, and what the assistant
-- brings from its other sources.
ALTER TABLE signals DROP CONSTRAINT signals_kind_check;
ALTER TABLE signals ADD CONSTRAINT signals_kind_check
  CHECK (kind IN ('error', 'uptime', 'visits_drop', 'deploy_failed', 'usage', 'dependency', 'task', 'external'));
