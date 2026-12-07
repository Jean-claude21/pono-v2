-- Where a project's tasks live (080, D-086): the code host's issues (056), or a tracker (Linear).
-- Pono reads and writes them there and keeps no copy: no two-way sync.

ALTER TABLE connections DROP CONSTRAINT connections_kind_check;
ALTER TABLE connections ADD CONSTRAINT connections_kind_check
  CHECK (kind IN ('code_host', 'hosting', 'database', 'ai', 'analytics', 'errors', 'mail', 'tasks'));

ALTER TABLE projects ADD COLUMN task_source text NOT NULL DEFAULT 'code_host'
  CHECK (length(task_source) BETWEEN 1 AND 40);
-- The tracker's team the tasks go to; null with the code host.
ALTER TABLE projects ADD COLUMN task_source_ref text CHECK (length(task_source_ref) <= 200);
