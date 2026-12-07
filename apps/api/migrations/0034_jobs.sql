-- Pono launches the work (072, D-078): one row per attempt Pono started on a sandbox. The sandbox
-- says it ended with a single-use token (only its hash is kept), before the job's deadline.

CREATE TABLE jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  project_id uuid NOT NULL REFERENCES projects (id) ON DELETE CASCADE,
  number integer NOT NULL CHECK (number > 0),
  window_id uuid REFERENCES windows (id) ON DELETE SET NULL,
  -- First or second try within the same window, each with a fresh context.
  attempt smallint NOT NULL DEFAULT 1 CHECK (attempt BETWEEN 1 AND 2),
  status text NOT NULL DEFAULT 'running' CHECK (status IN ('running', 'done', 'failed', 'expired')),
  agent text CHECK (length(agent) <= 40),
  sandbox_job text CHECK (length(sandbox_job) <= 60),
  -- Set when launched, cleared at the first call: a second call finds nothing.
  token_hash text,
  expires_at timestamptz NOT NULL,
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  outcome jsonb
);
CREATE INDEX jobs_org ON jobs (organization_id);
CREATE INDEX jobs_project ON jobs (project_id, started_at DESC);
CREATE UNIQUE INDEX jobs_token ON jobs (token_hash) WHERE token_hash IS NOT NULL;
ALTER TABLE jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE jobs FORCE ROW LEVEL SECURITY;
CREATE POLICY jobs_isolation ON jobs
  USING (organization_id = pono_current_organization())
  WITH CHECK (organization_id = pono_current_organization());
-- The hook below runs as the owner, before any organization is known.
CREATE POLICY jobs_owner_hook ON jobs FOR ALL TO pono_owner USING (true) WITH CHECK (true);
GRANT SELECT, INSERT, UPDATE ON jobs TO pono_app;

-- The sandbox's call, once: the token is spent whatever happens next.
CREATE FUNCTION job_hook(p_job uuid, p_token_hash text)
  RETURNS TABLE (id uuid, organization_id uuid, project_id uuid, number integer, attempt smallint,
                 window_id uuid, started_at timestamptz)
  LANGUAGE sql SECURITY DEFINER SET search_path = public
  AS $$
    UPDATE jobs SET token_hash = NULL
    WHERE jobs.id = p_job AND jobs.token_hash = p_token_hash AND jobs.status = 'running'
      AND jobs.expires_at > now()
    RETURNING jobs.id, jobs.organization_id, jobs.project_id, jobs.number, jobs.attempt,
              jobs.window_id, jobs.started_at
  $$;
REVOKE ALL ON FUNCTION job_hook(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION job_hook(uuid, text) TO pono_app;

-- Three failed launches in a row take the project out of the windows until the person says so.
ALTER TABLE projects ADD COLUMN launch_paused_at timestamptz;
