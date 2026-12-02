-- The rules of the game (055, D-065): the person's general instructions and their own choices on
-- the criteria the operator leaves open; a project's own instructions. The operator's policy lives in
-- platform_settings (keys « policy.* »), set from the Administration; Pono's base is in the code.

CREATE TABLE org_settings (
  organization_id uuid PRIMARY KEY REFERENCES organizations (id) ON DELETE CASCADE,
  instructions text NOT NULL DEFAULT '' CHECK (length(instructions) <= 6000),
  -- The person's values for the criteria the operator did not lock, by key.
  policy jsonb NOT NULL DEFAULT '{}',
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE org_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE org_settings FORCE ROW LEVEL SECURITY;
CREATE POLICY org_settings_isolation ON org_settings
  USING (organization_id = pono_current_organization())
  WITH CHECK (organization_id = pono_current_organization());
GRANT SELECT, INSERT, UPDATE ON org_settings TO pono_app;

ALTER TABLE projects
  ADD COLUMN instructions text NOT NULL DEFAULT '' CHECK (length(instructions) <= 6000);

-- Everyone reads the operator's policy (never a sealed value): the console shows what is locked.
CREATE FUNCTION platform_policy()
  RETURNS TABLE (key text, value text)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
  AS $$ SELECT key, value FROM platform_settings WHERE key LIKE 'policy.%' AND NOT sealed $$;
GRANT EXECUTE ON FUNCTION platform_policy() TO pono_app;
