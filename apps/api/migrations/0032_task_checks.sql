-- The checks after an attempt (069): Pono verifies before asking the person to decide.
-- verify_result: the latest verify verdict taken while the attempt ran (with the two captures).
-- checks: Pono's judgement of the attempt (verify, design, criteria), kept with the task.
ALTER TABLE task_runs
  ADD COLUMN verify_result jsonb,
  ADD COLUMN checks jsonb;
