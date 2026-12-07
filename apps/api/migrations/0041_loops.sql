-- The loop engine (081, D-087): what Pono watches, one card per loop. The loops themselves are
-- code (source, trigger, action); the person chooses each loop's level and threshold.

CREATE TABLE loop_settings (
  organization_id uuid NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  loop text NOT NULL CHECK (length(loop) BETWEEN 1 AND 60),
  level text NOT NULL CHECK (level IN ('observe', 'propose', 'act_window', 'act_alone')),
  -- The loop's own threshold (a percentage, a count), when it has one; null keeps the default.
  threshold integer CHECK (threshold BETWEEN 1 AND 10000),
  updated_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, loop)
);
ALTER TABLE loop_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE loop_settings FORCE ROW LEVEL SECURITY;
CREATE POLICY loop_settings_isolation ON loop_settings
  USING (organization_id = pono_current_organization())
  WITH CHECK (organization_id = pono_current_organization());
GRANT SELECT, INSERT, UPDATE ON loop_settings TO pono_app;
