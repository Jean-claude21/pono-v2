-- Windows and pauses (071): when the agent may work alone. A window opens and closes on the hourly
-- cycle only (D-047), so the database sleeps between two cycles.

CREATE TABLE windows (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 60),
  -- night, weekend, now (a one-off stretch) or custom.
  kind text NOT NULL CHECK (kind IN ('night', 'weekend', 'now', 'custom')),
  -- Recurring windows: the local days it starts on (0 Sunday … 6 Saturday) and its whole hours;
  -- end_hour <= start_hour runs past midnight.
  days smallint[] NOT NULL DEFAULT '{0,1,2,3,4,5,6}',
  start_hour smallint CHECK (start_hour BETWEEN 0 AND 23),
  end_hour smallint CHECK (end_hour BETWEEN 0 AND 23),
  -- One-off windows (« now for 2 h »): absolute bounds, the end on a whole hour.
  starts_at timestamptz,
  ends_at timestamptz,
  enabled boolean NOT NULL DEFAULT true,
  -- The projects it covers; null for all.
  projects uuid[],
  max_tasks smallint NOT NULL DEFAULT 3 CHECK (max_tasks BETWEEN 1 AND 50),
  budget_minutes integer CHECK (budget_minutes > 0),
  budget_micros bigint CHECK (budget_micros > 0),
  -- How far the agent goes alone: a pull request only, or up to the preview.
  reach text NOT NULL DEFAULT 'pr' CHECK (reach IN ('pr', 'preview')),
  -- The occurrence under way, as the hourly cycle saw it.
  opened_at timestamptz,
  closed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (
    (kind = 'now' AND starts_at IS NOT NULL AND ends_at > starts_at)
    OR (kind <> 'now' AND start_hour IS NOT NULL AND end_hour IS NOT NULL)
  )
);
CREATE INDEX windows_org ON windows (organization_id);
ALTER TABLE windows ENABLE ROW LEVEL SECURITY;
ALTER TABLE windows FORCE ROW LEVEL SECURITY;
CREATE POLICY windows_isolation ON windows
  USING (organization_id = pono_current_organization())
  WITH CHECK (organization_id = pono_current_organization());
GRANT SELECT, INSERT, UPDATE, DELETE ON windows TO pono_app;

-- « Pono, pause jeudi »: whole local days when no window opens, for the account or one project.
CREATE TABLE pauses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  project_id uuid REFERENCES projects (id) ON DELETE CASCADE,
  starts_on date NOT NULL,
  ends_on date NOT NULL CHECK (ends_on >= starts_on),
  note text CHECK (length(note) <= 300),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX pauses_org ON pauses (organization_id);
ALTER TABLE pauses ENABLE ROW LEVEL SECURITY;
ALTER TABLE pauses FORCE ROW LEVEL SECURITY;
CREATE POLICY pauses_isolation ON pauses
  USING (organization_id = pono_current_organization())
  WITH CHECK (organization_id = pono_current_organization());
GRANT SELECT, INSERT, DELETE ON pauses TO pono_app;
