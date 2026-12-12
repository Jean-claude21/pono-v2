-- 130: a plan proposed from the brief. The chat proposes phases and tasks, each tied to a use of
-- the validated brief; the person validates it in the console. Then Pono writes .pono/plan.yaml in a
-- pull request and adds the tasks for the routine, in order. `tasks` maps each plan task to its issue.
CREATE TABLE plan_proposals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  project_id uuid NOT NULL REFERENCES projects (id) ON DELETE CASCADE,
  brief_id uuid REFERENCES briefs (id) ON DELETE SET NULL,
  plan jsonb NOT NULL CHECK (jsonb_typeof(plan) = 'object'),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'validated', 'dropped')),
  tasks jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(tasks) = 'object'),
  pull_request integer,
  validated_at timestamptz,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX plan_proposals_by_project ON plan_proposals (organization_id, project_id, created_at);
ALTER TABLE plan_proposals ENABLE ROW LEVEL SECURITY;
ALTER TABLE plan_proposals FORCE ROW LEVEL SECURITY;
CREATE POLICY plan_proposals_isolation ON plan_proposals
  USING (organization_id = pono_current_organization())
  WITH CHECK (organization_id = pono_current_organization());
GRANT SELECT, INSERT, UPDATE, DELETE ON plan_proposals TO pono_app;
