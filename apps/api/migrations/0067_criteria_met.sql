-- 142: the criteria the agent (launched by Pono, or in a chat) says it checked itself, word for word.
-- The verification counts a criterion met when it is ticked on the issue OR named here: no agent
-- can tick an issue's boxes, so without this every task failed « criteria not met ».
ALTER TABLE task_runs ADD COLUMN criteria_met text[];
