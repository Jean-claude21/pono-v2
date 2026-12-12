-- 112: Gemini CLI and Copilot CLI work in the sandbox too, each with a key the person pastes once
-- (a Gemini API key, a GitHub token with the « Copilot Requests » permission), kept sealed like
-- Claude Code's. RLS of both tables is unchanged.
ALTER TABLE agent_accounts DROP CONSTRAINT agent_accounts_agent_check;
ALTER TABLE agent_accounts ADD CONSTRAINT agent_accounts_agent_check
  CHECK (agent IN ('claude-code', 'codex', 'gemini-cli', 'copilot-cli'));
ALTER TABLE projects DROP CONSTRAINT projects_coding_agent_check;
ALTER TABLE projects ADD CONSTRAINT projects_coding_agent_check
  CHECK (coding_agent IS NULL OR coding_agent IN ('claude-code', 'codex', 'gemini-cli', 'copilot-cli'));
