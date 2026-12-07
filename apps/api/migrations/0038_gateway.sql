-- The gateway (078, D-084): the person's own MCP servers, reached by Pono for the agent and the
-- chats, which never see their keys. Each server has one right: read (only its read-only tools),
-- propose (the others wait for the person), act. A launched agent gets a work token: one task, a
-- few hours, revoked when the attempt ends.

CREATE TABLE outside_servers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  name text NOT NULL CHECK (name ~ '^[a-z0-9][a-z0-9-]{0,39}$'),
  url text NOT NULL CHECK (url ~ '^https://' AND length(url) <= 500),
  auth text NOT NULL CHECK (auth IN ('oauth', 'key', 'none')),
  -- The key, or the OAuth tokens (access, refresh, expiry), sealed.
  sealed_credential text,
  -- While OAuth is pending: the registered client, the verifier and the state, sealed.
  sealed_oauth text,
  oauth_state text UNIQUE,
  status text NOT NULL CHECK (status IN ('pending', 'active', 'failed')),
  access text NOT NULL DEFAULT 'read' CHECK (access IN ('read', 'propose', 'act')),
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_used_at timestamptz,
  UNIQUE (organization_id, name)
);
ALTER TABLE outside_servers ENABLE ROW LEVEL SECURITY;
ALTER TABLE outside_servers FORCE ROW LEVEL SECURITY;
CREATE POLICY outside_servers_isolation ON outside_servers
  USING (organization_id = pono_current_organization())
  WITH CHECK (organization_id = pono_current_organization());
GRANT SELECT, INSERT, UPDATE, DELETE ON outside_servers TO pono_app;

CREATE TABLE work_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  project_id uuid NOT NULL REFERENCES projects (id) ON DELETE CASCADE,
  task_number integer NOT NULL,
  job_id uuid,
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE work_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE work_tokens FORCE ROW LEVEL SECURITY;
CREATE POLICY work_tokens_isolation ON work_tokens
  USING (organization_id = pono_current_organization())
  WITH CHECK (organization_id = pono_current_organization());
GRANT SELECT, INSERT, UPDATE, DELETE ON work_tokens TO pono_app;
-- The lookup below runs as the owner, without an organization: it may read the tokens, nothing more.
CREATE POLICY work_tokens_owner_lookup ON work_tokens FOR SELECT TO pono_owner USING (true);

-- A work token arrives without a session: valid, not revoked, not expired, or nothing.
CREATE FUNCTION work_token_lookup(p_hash text, p_now timestamptz)
  RETURNS TABLE (id uuid, organization_id uuid, project_id uuid, task_number integer)
  LANGUAGE sql SECURITY DEFINER SET search_path = public
  AS $$ SELECT id, organization_id, project_id, task_number FROM work_tokens
        WHERE token_hash = p_hash AND revoked_at IS NULL AND expires_at > p_now $$;
REVOKE ALL ON FUNCTION work_token_lookup(text, timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION work_token_lookup(text, timestamptz) TO pono_app;

CREATE TABLE outside_proposals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  server_id uuid NOT NULL REFERENCES outside_servers (id) ON DELETE CASCADE,
  tool text NOT NULL,
  arguments jsonb NOT NULL DEFAULT '{}',
  project_id uuid REFERENCES projects (id) ON DELETE CASCADE,
  task_number integer,
  status text NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting', 'done', 'declined', 'failed')),
  result jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  decided_at timestamptz
);
ALTER TABLE outside_proposals ENABLE ROW LEVEL SECURITY;
ALTER TABLE outside_proposals FORCE ROW LEVEL SECURITY;
CREATE POLICY outside_proposals_isolation ON outside_proposals
  USING (organization_id = pono_current_organization())
  WITH CHECK (organization_id = pono_current_organization());
GRANT SELECT, INSERT, UPDATE, DELETE ON outside_proposals TO pono_app;
