-- 132: the plan lives in the conversation. The assistant keeps a live draft in Pono on every call:
-- the brief grows as the person talks (who and uses may come later), with the problem, what will
-- never be built, the assumptions made, the track, the phased plan and the conversation it comes
-- from. The person's word in the chat launches it; nothing waits for a console click.
ALTER TABLE briefs ALTER COLUMN who DROP NOT NULL;
ALTER TABLE briefs ALTER COLUMN uses SET DEFAULT '[]';
ALTER TABLE briefs
  ADD COLUMN problem text CHECK (length(problem) <= 2000),
  ADD COLUMN never jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(never) = 'array'),
  ADD COLUMN assumptions jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(assumptions) = 'array'),
  ADD COLUMN track text CHECK (track IN ('quick', 'complete')),
  ADD COLUMN plan jsonb CHECK (plan IS NULL OR jsonb_typeof(plan) = 'object'),
  ADD COLUMN conversation text CHECK (length(conversation) <= 40000),
  ADD COLUMN updated_at timestamptz NOT NULL DEFAULT now();
-- 132: a plan runs one phase at a time (rolling wave): the phase whose tasks are open.
ALTER TABLE plan_proposals ADD COLUMN current_phase text;
