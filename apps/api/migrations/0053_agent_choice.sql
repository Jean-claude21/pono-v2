-- 111: which coding agent gets the tasks. One connected agent is the default for every project;
-- a project may name another one as its exception. Without either, the first connected agent
-- works, as before. RLS of both tables is unchanged.
ALTER TABLE agent_accounts ADD COLUMN is_default boolean NOT NULL DEFAULT false;
CREATE UNIQUE INDEX agent_accounts_one_default ON agent_accounts (organization_id) WHERE is_default;
ALTER TABLE projects ADD COLUMN coding_agent text
  CHECK (coding_agent IS NULL OR coding_agent IN ('claude-code', 'codex'));
