-- « For …, I use … » (077, D-083): which tool serves each use, for the account and, as an exception,
-- for one project. A use without a choice falls back on the connected service of its kind. The
-- provider is a name: a tool may be chosen before Pono can connect it.

CREATE TABLE tool_choices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  -- null: the account's default.
  project_id uuid REFERENCES projects (id) ON DELETE CASCADE,
  usage text NOT NULL CHECK (usage IN ('tasks', 'errors', 'deploys', 'mail', 'payments', 'visits', 'marketing', 'database')),
  provider text NOT NULL CHECK (length(provider) BETWEEN 1 AND 60),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX tool_choices_account ON tool_choices (organization_id, usage) WHERE project_id IS NULL;
CREATE UNIQUE INDEX tool_choices_project ON tool_choices (project_id, usage) WHERE project_id IS NOT NULL;
ALTER TABLE tool_choices ENABLE ROW LEVEL SECURITY;
ALTER TABLE tool_choices FORCE ROW LEVEL SECURITY;
CREATE POLICY tool_choices_isolation ON tool_choices
  USING (organization_id = pono_current_organization())
  WITH CHECK (organization_id = pono_current_organization());
GRANT SELECT, INSERT, UPDATE, DELETE ON tool_choices TO pono_app;
