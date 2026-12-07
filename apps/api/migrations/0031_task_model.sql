-- The task model (068): a clear state, what an attempt cost and left behind, and the task's history.
-- The tasks themselves stay the project's code-host issues (D-066).

ALTER TABLE task_runs
  ADD COLUMN state text NOT NULL DEFAULT 'ready' CHECK (state IN (
    'ready', 'scheduled', 'running', 'verifying', 'to_decide', 'accepted', 'returned', 'handed_back', 'later')),
  -- The agent's report on its last attempt: what it did, its doubts, what it left undone.
  ADD COLUMN report jsonb NOT NULL DEFAULT '{}',
  ADD COLUMN duration_seconds integer CHECK (duration_seconds >= 0),
  ADD COLUMN cost_micros bigint CHECK (cost_micros >= 0),
  ADD COLUMN commit_sha text CHECK (length(commit_sha) <= 64),
  ADD COLUMN agent_log_url text CHECK (length(agent_log_url) <= 500),
  -- The person's word when sending a task back.
  ADD COLUMN return_note text CHECK (length(return_note) <= 2000);

UPDATE task_runs SET state = CASE
  WHEN handed_back THEN 'handed_back'
  WHEN last_outcome = 'done' THEN 'to_decide'
  ELSE 'ready' END;

CREATE TABLE task_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  organization_id uuid NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  project_id uuid NOT NULL REFERENCES projects (id) ON DELETE CASCADE,
  number integer NOT NULL CHECK (number > 0),
  from_state text NOT NULL,
  to_state text NOT NULL,
  move text NOT NULL CHECK (length(move) <= 40),
  -- Who moved it, through what (principle 9); the system acts for no person.
  actor_person uuid REFERENCES people (id) ON DELETE SET NULL,
  channel text NOT NULL CHECK (channel IN ('console', 'mcp', 'system')),
  note text CHECK (length(note) <= 2000),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX task_events_task ON task_events (project_id, number, id);
ALTER TABLE task_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE task_events FORCE ROW LEVEL SECURITY;
CREATE POLICY task_events_isolation ON task_events
  USING (organization_id = pono_current_organization())
  WITH CHECK (organization_id = pono_current_organization());
-- The history is only ever added to.
GRANT SELECT, INSERT ON task_events TO pono_app;
