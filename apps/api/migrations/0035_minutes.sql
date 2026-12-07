-- Minutes, budget and tokens (074, D-080). A minute is a minute a sandbox is awake, whatever woke it
-- (a window, the chat, the console). Pono counts them itself, day by day, by project, by origin, and
-- by task when its own launch runs; the agent's tokens land on the same row at the end of a job.

CREATE TABLE usage_minutes (
  organization_id uuid NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  project_id uuid NOT NULL REFERENCES projects (id) ON DELETE CASCADE,
  day date NOT NULL,
  origin text NOT NULL CHECK (origin IN ('window', 'chat', 'console')),
  -- The task Pono launched while the minutes ran; 0 when none.
  number integer NOT NULL DEFAULT 0 CHECK (number >= 0),
  minutes numeric(10, 2) NOT NULL DEFAULT 0 CHECK (minutes >= 0),
  tokens_in bigint NOT NULL DEFAULT 0 CHECK (tokens_in >= 0),
  tokens_out bigint NOT NULL DEFAULT 0 CHECK (tokens_out >= 0),
  PRIMARY KEY (project_id, day, origin, number)
);
CREATE INDEX usage_minutes_org_day ON usage_minutes (organization_id, day);
ALTER TABLE usage_minutes ENABLE ROW LEVEL SECURITY;
ALTER TABLE usage_minutes FORCE ROW LEVEL SECURITY;
CREATE POLICY usage_minutes_isolation ON usage_minutes
  USING (organization_id = pono_current_organization())
  WITH CHECK (organization_id = pono_current_organization());
GRANT SELECT, INSERT, UPDATE ON usage_minutes TO pono_app;

-- The person's own monthly ceiling: one for the account (project_id null), one per project.
CREATE TABLE budgets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  project_id uuid REFERENCES projects (id) ON DELETE CASCADE,
  minutes integer CHECK (minutes BETWEEN 1 AND 1000000),
  tokens bigint CHECK (tokens BETWEEN 1 AND 100000000000),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX budgets_account ON budgets (organization_id) WHERE project_id IS NULL;
CREATE UNIQUE INDEX budgets_project ON budgets (project_id) WHERE project_id IS NOT NULL;
ALTER TABLE budgets ENABLE ROW LEVEL SECURITY;
ALTER TABLE budgets FORCE ROW LEVEL SECURITY;
CREATE POLICY budgets_isolation ON budgets
  USING (organization_id = pono_current_organization())
  WITH CHECK (organization_id = pono_current_organization());
GRANT SELECT, INSERT, UPDATE, DELETE ON budgets TO pono_app;

-- Where the count of an awake sandbox stands, and what woke it.
ALTER TABLE project_servers
  ADD COLUMN metered_at timestamptz,
  ADD COLUMN awake_origin text CHECK (awake_origin IN ('window', 'chat', 'console'));

-- What a plan sells besides servers awake at once: minutes per month (null: not counted yet).
ALTER TABLE plan_offers
  ADD COLUMN monthly_minutes integer CHECK (monthly_minutes BETWEEN 1 AND 10000000);

CREATE FUNCTION admin_set_offer_minutes(p_plan text, p_minutes integer)
  RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public
  AS $$ UPDATE plan_offers SET monthly_minutes = p_minutes, updated_at = now() WHERE plan = p_plan $$;
REVOKE ALL ON FUNCTION admin_set_offer_minutes(text, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION admin_set_offer_minutes(text, integer) TO pono_app;

-- The agent's tokens on its task, all attempts together.
ALTER TABLE task_runs
  ADD COLUMN tokens_in bigint NOT NULL DEFAULT 0,
  ADD COLUMN tokens_out bigint NOT NULL DEFAULT 0;
