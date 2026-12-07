import { createFileRoute } from '@tanstack/react-router';
import { useState } from 'react';
import { SubNav } from '@/features/shell/SubNav';
import { Shell } from '@/features/shell/Shell';
import { PageHead } from '@/features/shell/ui';
import { BaseRules, InstructionsCard, PersonRules, type PolicyEntry } from '@/features/rules/Rules';
import { SummaryCard } from '@/features/night/Night';
import { useApi } from '@/lib/api';
import { label } from '@/lib/labels';
import * as m from '@/paraglide/messages.js';
import { Loops } from '@/features/loops/Loops';

export const Route = createFileRoute('/rules')({
  component: () => (
    <Shell section="account">
      <SubNav group="account" current="rules" />
      <Rules />
    </Shell>
  ),
});

/** The rules of the game (055): what the AI and Pono respect on every project. */
function Rules() {
  const data = useApi<{ base: string[]; criteria: PolicyEntry[] }>('/v1/policy');
  const [criteria, setCriteria] = useState<PolicyEntry[] | null>(null);
  if (!data.result) return <p className="mute">{m.loading()}</p>;
  if (!data.result.ok) return <p className="notice">{label('error', data.result.error.code)}</p>;
  return (
    <>
      <PageHead title={m.rules_title()} intro={m.rules_intro()} />
      <InstructionsCard
        path="/v1/instructions"
        title={m.rules_general_title()}
        help={m.rules_general_help()}
        placeholder={m.rules_general_placeholder()}
      />
      <PersonRules criteria={criteria ?? data.result.data.criteria} onChange={setCriteria} />
      <Loops />
      <SummaryCard />
      <BaseRules base={data.result.data.base} />
    </>
  );
}
