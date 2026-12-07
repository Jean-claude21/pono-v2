-- What each person has already seen in « À décider » (066): the console shows the unseen with a dot.
-- The decisions themselves are computed (todo); only the fact of having looked is kept.

CREATE TABLE decisions_seen (
  organization_id uuid NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  person_id uuid NOT NULL REFERENCES people (id) ON DELETE CASCADE,
  -- A stable id built from the decision's kind, project and number (todoId).
  decision_id text NOT NULL CHECK (length(decision_id) BETWEEN 1 AND 300),
  seen_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (person_id, decision_id)
);
CREATE INDEX decisions_seen_org ON decisions_seen (organization_id);
ALTER TABLE decisions_seen ENABLE ROW LEVEL SECURITY;
ALTER TABLE decisions_seen FORCE ROW LEVEL SECURITY;
CREATE POLICY decisions_seen_isolation ON decisions_seen
  USING (organization_id = pono_current_organization())
  WITH CHECK (organization_id = pono_current_organization());
GRANT SELECT, INSERT, UPDATE, DELETE ON decisions_seen TO pono_app;
