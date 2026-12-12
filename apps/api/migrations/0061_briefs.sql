-- 129: framing an idea. The chat asks five questions at most and proposes a brief; the person reads
-- it in the console, corrects it and validates it. A project is launched from a validated brief, and
-- a brief for a project already launched becomes a pull request on PRODUCT.md.
CREATE TABLE briefs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  project_id uuid REFERENCES projects (id) ON DELETE SET NULL,
  idea text NOT NULL CHECK (length(idea) BETWEEN 1 AND 2000),
  who text NOT NULL CHECK (length(who) BETWEEN 1 AND 500),
  uses jsonb NOT NULL CHECK (jsonb_typeof(uses) = 'array'),
  criteria jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(criteria) = 'array'),
  needs jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(needs) = 'array'),
  tone text,
  avoid text,
  lang text NOT NULL DEFAULT 'fr' CHECK (lang IN ('fr', 'en')),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'validated', 'dropped')),
  validated_at timestamptz,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX briefs_by_status ON briefs (organization_id, status, created_at);
ALTER TABLE briefs ENABLE ROW LEVEL SECURITY;
ALTER TABLE briefs FORCE ROW LEVEL SECURITY;
CREATE POLICY briefs_isolation ON briefs
  USING (organization_id = pono_current_organization())
  WITH CHECK (organization_id = pono_current_organization());
GRANT SELECT, INSERT, UPDATE, DELETE ON briefs TO pono_app;
