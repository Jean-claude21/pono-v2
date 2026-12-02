-- Activatable tools and the person's instructions (052, D-063): for each connected service, whether
-- the AI may read it to guide its work (« guide ») and whether a change in it raises a signal
-- (« signal »), with the person's own words on how to handle what comes back. A project may differ.
-- And the signals themselves: what came back, grouped, before it becomes a task.

ALTER TABLE connections
  ADD COLUMN guide boolean NOT NULL DEFAULT true,
  ADD COLUMN signal boolean NOT NULL DEFAULT false,
  ADD COLUMN instructions text NOT NULL DEFAULT '' CHECK (length(instructions) <= 4000);

-- An error tracker (GlitchTip, Sentry) for the person's own projects (052, step 4b).
ALTER TABLE connections DROP CONSTRAINT connections_kind_check;
ALTER TABLE connections ADD CONSTRAINT connections_kind_check
  CHECK (kind IN ('code_host', 'hosting', 'database', 'ai', 'analytics', 'errors'));

CREATE TABLE project_capabilities (
  organization_id uuid NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  project_id uuid NOT NULL REFERENCES projects (id) ON DELETE CASCADE,
  provider text NOT NULL,
  -- null: as the account says.
  guide boolean,
  signal boolean,
  instructions text CHECK (instructions IS NULL OR length(instructions) <= 4000),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (project_id, provider)
);

CREATE TABLE signals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  project_id uuid REFERENCES projects (id) ON DELETE CASCADE,
  -- The service it came from (a provider id), or « pono ».
  source text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('error', 'uptime', 'visits_drop', 'deploy_failed', 'usage')),
  -- What makes two arrivals the same signal (an error's group, a meter, a day).
  fingerprint text NOT NULL,
  title text NOT NULL CHECK (length(title) <= 300),
  level text NOT NULL CHECK (level IN ('info', 'warn', 'bad')),
  occurrences integer NOT NULL DEFAULT 1 CHECK (occurrences > 0),
  detail jsonb NOT NULL DEFAULT '{}',
  first_seen timestamptz NOT NULL DEFAULT now(),
  last_seen timestamptz NOT NULL DEFAULT now(),
  resolved_at timestamptz
);
CREATE UNIQUE INDEX signals_one_open ON signals (organization_id, fingerprint) WHERE resolved_at IS NULL;
CREATE INDEX signals_recent ON signals (organization_id, last_seen DESC);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['project_capabilities', 'signals'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY %I ON %I USING (organization_id = pono_current_organization()) WITH CHECK (organization_id = pono_current_organization())',
      t || '_isolation', t);
  END LOOP;
END $$;

GRANT SELECT, INSERT, UPDATE, DELETE ON project_capabilities TO pono_app;
GRANT SELECT, INSERT, UPDATE ON signals TO pono_app;
