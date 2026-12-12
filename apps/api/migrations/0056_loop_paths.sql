-- 121 (spec A of the generic model, D-126): a loop is data. A path says which measure to read,
-- on which projects, over how many days, which condition fires it, how often, what it does and
-- how far it may go (its level stays in loop_settings, like every loop). The kinds of signal and
-- of connection stop being closed lists: a new tool or a new path adds its own, by name.

ALTER TABLE signals DROP CONSTRAINT signals_kind_check;
ALTER TABLE signals ADD CONSTRAINT signals_kind_check
  CHECK (length(kind) <= 80 AND kind ~ '^[a-z][a-z0-9_]*(:[a-z0-9_-]+)?$');

ALTER TABLE connections DROP CONSTRAINT connections_kind_check;
ALTER TABLE connections ADD CONSTRAINT connections_kind_check
  CHECK (kind ~ '^[a-z][a-z0-9_]{1,39}$');

CREATE TABLE loop_paths (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  -- The person's own words for it, as shown on the map.
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 80),
  -- The measure read, from the catalogue (« sales.count », « visits.count »…).
  measure text NOT NULL CHECK (measure ~ '^[a-z][a-z0-9_]*\.[a-z0-9_]+$'),
  -- null: every project of the organization.
  projects uuid[],
  window_days integer NOT NULL CHECK (window_days BETWEEN 1 AND 90),
  op text NOT NULL CHECK (op IN ('eq', 'lt', 'lte', 'gt', 'gte')),
  value numeric NOT NULL,
  rhythm text NOT NULL CHECK (rhythm IN ('hourly', 'daily', 'weekly')),
  action text NOT NULL CHECK (action ~ '^[a-z][a-z0-9_]{1,39}$'),
  -- What « done » means for the task it makes.
  criteria text[] NOT NULL DEFAULT '{}',
  enabled boolean NOT NULL DEFAULT true,
  last_run_at timestamptz,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX loop_paths_by_org ON loop_paths (organization_id, created_at);
ALTER TABLE loop_paths ENABLE ROW LEVEL SECURITY;
ALTER TABLE loop_paths FORCE ROW LEVEL SECURITY;
CREATE POLICY loop_paths_isolation ON loop_paths
  USING (organization_id = pono_current_organization())
  WITH CHECK (organization_id = pono_current_organization());
GRANT SELECT, INSERT, UPDATE, DELETE ON loop_paths TO pono_app;
GRANT DELETE ON loop_settings TO pono_app;
