-- Keys per project (079, D-085): for each service whose API allows it, Pono makes one key per
-- project with the least rights, from the person's own key, and revokes it when asked, when the
-- key is regenerated, or when the service is cut. A leak touches one project only.

ALTER TABLE connections DROP CONSTRAINT connections_kind_check;
ALTER TABLE connections ADD CONSTRAINT connections_kind_check
  CHECK (kind IN ('code_host', 'hosting', 'database', 'ai', 'analytics', 'errors', 'mail'));

CREATE TABLE project_keys (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  project_id uuid NOT NULL REFERENCES projects (id) ON DELETE CASCADE,
  provider text NOT NULL,
  -- The provider's id for the key, to revoke it; never the key itself.
  external_id text NOT NULL,
  -- The project variable it fills (its value is sealed there, D-007).
  variable text NOT NULL,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz
);
CREATE UNIQUE INDEX project_keys_active ON project_keys (project_id, provider) WHERE revoked_at IS NULL;
ALTER TABLE project_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE project_keys FORCE ROW LEVEL SECURITY;
CREATE POLICY project_keys_isolation ON project_keys
  USING (organization_id = pono_current_organization())
  WITH CHECK (organization_id = pono_current_organization());
GRANT SELECT, INSERT, UPDATE ON project_keys TO pono_app;
