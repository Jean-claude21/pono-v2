-- After going live (083, D-089): a release that broke production in the hour after its merge opens
-- a signal, and the « after » loop decides whether to roll back.

ALTER TABLE signals DROP CONSTRAINT signals_kind_check;
ALTER TABLE signals ADD CONSTRAINT signals_kind_check
  CHECK (kind IN ('error', 'uptime', 'visits_drop', 'deploy_failed', 'usage', 'dependency', 'task',
                  'external', 'ci_failed', 'release_broken'));
