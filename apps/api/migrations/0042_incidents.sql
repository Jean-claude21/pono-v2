-- Incidents and deployments (082, D-088): a failed workflow or deployment on the code host becomes
-- a signal, and through the loop engine a « repair » task.

ALTER TABLE signals DROP CONSTRAINT signals_kind_check;
ALTER TABLE signals ADD CONSTRAINT signals_kind_check
  CHECK (kind IN ('error', 'uptime', 'visits_drop', 'deploy_failed', 'usage', 'dependency', 'task',
                  'external', 'ci_failed'));

-- When Pono's own webhook was set on the project's repository (workflows and deployments).
ALTER TABLE projects ADD COLUMN events_hook_at timestamptz;

-- A signed event names a repository: every project built from it, with its default branch.
CREATE FUNCTION projects_of_repository(p_repository text)
  RETURNS TABLE (organization_id uuid, project_id uuid, name text, default_branch text)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
  AS $$
    SELECT p.organization_id, p.id, p.name, p.default_branch FROM projects p
    WHERE lower(p.repository) = lower(p_repository)
  $$;
REVOKE ALL ON FUNCTION projects_of_repository(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION projects_of_repository(text) TO pono_app;
