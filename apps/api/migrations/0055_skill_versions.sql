-- 114: every save of a person's own skill or template is kept, to read an earlier version and go
-- back to it. Only the organization reads and adds its own versions; nobody rewrites one.
CREATE TABLE catalog_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('template', 'skill')),
  name text NOT NULL CHECK (name ~ '^[a-z0-9][a-z0-9-]{1,48}$'),
  body jsonb NOT NULL,
  saved_by uuid,
  saved_by_login text,
  saved_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX catalog_versions_by_entry ON catalog_versions (organization_id, kind, name, saved_at DESC);
ALTER TABLE catalog_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE catalog_versions FORCE ROW LEVEL SECURITY;
CREATE POLICY catalog_versions_isolation ON catalog_versions
  USING (organization_id = pono_current_organization())
  WITH CHECK (organization_id = pono_current_organization());
GRANT SELECT, INSERT, DELETE ON catalog_versions TO pono_app;

-- 114: the base skills the operator locked (« skills.locked », a JSON list of names), read by every
-- organization; safety skills are locked by Pono's code whatever the list says.
CREATE FUNCTION platform_skill_locks()
  RETURNS text
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
  AS $$ SELECT value FROM platform_settings WHERE key = 'skills.locked' AND NOT sealed $$;
GRANT EXECUTE ON FUNCTION platform_skill_locks() TO pono_app;
