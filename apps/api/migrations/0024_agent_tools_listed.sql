-- When each agent last read Pono's tool list (040): a chat keeps the list it read when it was
-- connected, and misses every tool added since. The console says when to connect it again.
ALTER TABLE agent_tokens ADD COLUMN tools_listed_at timestamptz;
