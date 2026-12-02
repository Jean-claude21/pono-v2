-- The person's error tracker (054, D-064): GlitchTip or Sentry, on their own account. Each project
-- is linked to one of the tracker's projects; the tracker calls Pono on a webhook whose token belongs
-- to one connection, so a client's alerts reach only their organization.

ALTER TABLE projects
  ADD COLUMN errors_provider text,
  ADD COLUMN errors_project text,
  ADD CHECK ((errors_provider IS NULL) = (errors_project IS NULL));

-- The webhook token: its hash to find the connection, sealed to give the address again.
ALTER TABLE connections
  ADD COLUMN hook_hash text UNIQUE,
  ADD COLUMN hook_sealed text;

-- A webhook arrives without a session: this function, and only it, finds the organization from the
-- token's hash. The owner may read a connection that has a hook, nothing more.
CREATE POLICY connections_owner_hook ON connections FOR SELECT TO pono_owner USING (hook_hash IS NOT NULL);

CREATE FUNCTION connection_by_hook(p_hash text)
  RETURNS TABLE (organization_id uuid, provider text)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
  AS $$
    SELECT organization_id, provider FROM connections
    WHERE hook_hash = p_hash AND status = 'active'
  $$;

GRANT EXECUTE ON FUNCTION connection_by_hook(text) TO pono_app;
