-- Business and learning (084, D-090): the person's sales service as a connection, a weekly summary
-- per project with at most three proposals, and the notes an agent proposes for a project's
-- instructions after a task. Pono proposes; the person decides; nothing is launched alone.

ALTER TABLE connections DROP CONSTRAINT connections_kind_check;
ALTER TABLE connections ADD CONSTRAINT connections_kind_check
  CHECK (kind IN ('code_host', 'hosting', 'database', 'ai', 'analytics', 'errors', 'mail', 'tasks',
                  'sales'));

-- One summary per project and week (the week's Monday, UTC): figures read at the providers.
CREATE TABLE business_weeks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  project_id uuid NOT NULL REFERENCES projects (id) ON DELETE CASCADE,
  week date NOT NULL,
  summary jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (project_id, week)
);
ALTER TABLE business_weeks ENABLE ROW LEVEL SECURITY;
ALTER TABLE business_weeks FORCE ROW LEVEL SECURITY;
CREATE POLICY business_weeks_isolation ON business_weeks
  USING (organization_id = pono_current_organization())
  WITH CHECK (organization_id = pono_current_organization());
GRANT SELECT, INSERT ON business_weeks TO pono_app;

-- At most three per summary; each becomes a task or is let go by the person, never by Pono.
CREATE TABLE business_proposals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  project_id uuid NOT NULL REFERENCES projects (id) ON DELETE CASCADE,
  week date NOT NULL,
  kind text NOT NULL CHECK (kind IN ('sales_drop', 'no_sales', 'visits_drop', 'sales_up')),
  detail jsonb NOT NULL DEFAULT '{}',
  status text NOT NULL DEFAULT 'proposed' CHECK (status IN ('proposed', 'task', 'dismissed')),
  task_number integer,
  created_at timestamptz NOT NULL DEFAULT now(),
  decided_at timestamptz,
  UNIQUE (project_id, week, kind)
);
ALTER TABLE business_proposals ENABLE ROW LEVEL SECURITY;
ALTER TABLE business_proposals FORCE ROW LEVEL SECURITY;
CREATE POLICY business_proposals_isolation ON business_proposals
  USING (organization_id = pono_current_organization())
  WITH CHECK (organization_id = pono_current_organization());
GRANT SELECT, INSERT, UPDATE ON business_proposals TO pono_app;

-- What an agent learnt on a task, proposed for the project's instructions; the person accepts it.
CREATE TABLE project_notes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  project_id uuid NOT NULL REFERENCES projects (id) ON DELETE CASCADE,
  task_number integer NOT NULL,
  text text NOT NULL CHECK (length(text) BETWEEN 3 AND 500),
  status text NOT NULL DEFAULT 'proposed' CHECK (status IN ('proposed', 'accepted', 'dismissed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  decided_at timestamptz,
  UNIQUE (project_id, task_number)
);
ALTER TABLE project_notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE project_notes FORCE ROW LEVEL SECURITY;
CREATE POLICY project_notes_isolation ON project_notes
  USING (organization_id = pono_current_organization())
  WITH CHECK (organization_id = pono_current_organization());
GRANT SELECT, INSERT, UPDATE ON project_notes TO pono_app;
