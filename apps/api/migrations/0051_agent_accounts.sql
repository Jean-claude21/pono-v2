-- The coding agent, connected once for every project (100, D-106; replaces D-073's « Pono never
-- keeps it »). One sealed sign-in per agent and organization: Claude Code's long-lived token
-- (`claude setup-token`), Codex's sign-in file. Pono puts it in each sandbox only for the work,
-- and forgetting it here removes it everywhere.

CREATE TABLE agent_accounts (
  organization_id uuid NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  agent text NOT NULL CHECK (agent IN ('claude-code', 'codex')),
  -- How it is signed in, in the agent's words (claude.ai, ChatGPT), for the person.
  method text CHECK (length(method) <= 40),
  sealed_credential text NOT NULL,
  -- Codex refreshes its sign-in itself: the newest copy wins, wherever it was refreshed.
  refreshed_at timestamptz,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, agent)
);
ALTER TABLE agent_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE agent_accounts FORCE ROW LEVEL SECURITY;
CREATE POLICY agent_accounts_isolation ON agent_accounts
  USING (organization_id = pono_current_organization())
  WITH CHECK (organization_id = pono_current_organization());
GRANT SELECT, INSERT, UPDATE, DELETE ON agent_accounts TO pono_app;
