-- 123 (D-128): every loop is a path. A path the person writes may carry any condition (a value, a
-- change against the windows before, an event, or all of several); when it does, op and value are
-- unused. When each loop last read is kept apart from its level, for Pono's loops and the person's.

ALTER TABLE loop_paths ADD COLUMN condition jsonb;

CREATE TABLE loop_runs (
  organization_id uuid NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  loop text NOT NULL CHECK (length(loop) BETWEEN 1 AND 60),
  last_run_at timestamptz NOT NULL,
  PRIMARY KEY (organization_id, loop)
);
ALTER TABLE loop_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE loop_runs FORCE ROW LEVEL SECURITY;
CREATE POLICY loop_runs_isolation ON loop_runs
  USING (organization_id = pono_current_organization())
  WITH CHECK (organization_id = pono_current_organization());
GRANT SELECT, INSERT, UPDATE, DELETE ON loop_runs TO pono_app;
