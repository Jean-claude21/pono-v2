-- 125: a loop the person writes may call a tool of one of their MCP servers. The call (server,
-- tool, arguments) lives with the path; the server's own right (read, propose, act) still applies.
-- No new table: loop_paths keeps its RLS policy.
ALTER TABLE loop_paths ADD COLUMN call jsonb;
ALTER TABLE loop_paths ADD CONSTRAINT loop_paths_call_check
  CHECK ((action = 'call') = (call IS NOT NULL));
