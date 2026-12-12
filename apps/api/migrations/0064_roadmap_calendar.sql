-- 134: a project's roadmap as a calendar to subscribe to. Only the hash of the address's secret is
-- kept; the feed finds its project by that hash alone, through the function below.
ALTER TABLE projects ADD COLUMN calendar_hash text UNIQUE;

CREATE FUNCTION project_by_calendar(p_hash text)
  RETURNS TABLE (organization_id uuid, project_id uuid, name text)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
  AS $$
    SELECT organization_id, id, name FROM projects WHERE calendar_hash = p_hash
  $$;

GRANT EXECUTE ON FUNCTION project_by_calendar(text) TO pono_app;
