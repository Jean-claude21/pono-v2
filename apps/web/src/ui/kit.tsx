import type { CSSProperties, ReactNode } from 'react';
import {
  Button as SdkButton,
  Tooltip,
  TooltipContent,
  TooltipShortcut,
  TooltipTrigger,
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
  Switch,
  SwitchThumb,
} from './parts';

export type Tone = 'healthy' | 'active' | 'warning' | 'failing' | 'idle';

export function Button({
  variant = 'secondary',
  size = 'md',
  children,
  ...rest
}: Readonly<{
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  size?: 'sm' | 'md';
  children: ReactNode;
  onClick?: () => void;
  disabled?: boolean;
  type?: 'button' | 'submit';
  'aria-label'?: string;
  title?: string;
}>) {
  return (
    <SdkButton className={`btn btn-${variant}${size === 'sm' ? ' btn-sm' : ''}`} {...rest}>
      {children}
    </SdkButton>
  );
}

/** An icon-only button: its name is the tooltip, so screen readers and agents find it. */
export function IconButton({
  label,
  shortcut,
  onClick,
  children,
}: Readonly<{ label: string; shortcut?: string; onClick?: () => void; children: ReactNode }>) {
  return (
    <Tooltip shortcut={shortcut}>
      <TooltipTrigger className="ibtn" aria-label={label} onClick={onClick}>
        {children}
      </TooltipTrigger>
      <TooltipContent>
        {label}
        {shortcut && <TooltipShortcut />}
      </TooltipContent>
    </Tooltip>
  );
}

export function StateDot({ tone }: Readonly<{ tone: Tone }>) {
  // 093: every state is a square; « active » breathes instead of spinning.
  return <span className="ui-dot" data-state={tone} aria-hidden="true" />;
}

export function StateText({ tone, children }: Readonly<{ tone: Tone; children: ReactNode }>) {
  return (
    <span className="ui-state">
      <StateDot tone={tone} />
      {children}
    </span>
  );
}

/** A project's colour mark: its initial on its hue, or a small square. */
export function ProjectMark({
  name,
  hue,
  small,
}: Readonly<{ name: string; hue: string; small?: boolean }>) {
  const style = { '--hue': hue } as CSSProperties;
  if (small) return <span className="ui-mark-sm" style={style} aria-hidden="true" />;
  return (
    <span className="ui-mark" style={style} aria-hidden="true">
      {name.slice(0, 1).toUpperCase()}
    </span>
  );
}

/** The verdict: the answer first, then the facts behind it. */
export function Verdict({
  tone,
  head,
  facts,
}: Readonly<{ tone: Tone; head: ReactNode; facts?: ReactNode }>) {
  return (
    <div className="ui-verdict" data-state={tone} role="status">
      <StateText tone={tone}>
        <b>{head}</b>
      </StateText>
      {facts && <span className="facts">· {facts}</span>}
    </div>
  );
}

export function Segments<T extends string>({
  value,
  onChange,
  items,
  label,
}: Readonly<{
  value: T;
  onChange: (v: T) => void;
  items: { value: T; label: ReactNode }[];
  label: string;
}>) {
  return (
    <SegmentedControl value={value} onValueChange={(v) => v && onChange(v as T)} aria-label={label}>
      <SegmentedControlIndicator />
      {items.map((i) => (
        <SegmentedControlItem key={i.value} value={i.value}>
          {i.label}
        </SegmentedControlItem>
      ))}
    </SegmentedControl>
  );
}

export function Toggle({
  label,
  checked,
  onChange,
  disabled,
}: Readonly<{
  label: string;
  checked?: boolean;
  onChange?: (v: boolean) => void;
  disabled?: boolean;
}>) {
  return (
    <Switch aria-label={label} checked={checked} onCheckedChange={onChange} disabled={disabled}>
      <SwitchThumb />
    </Switch>
  );
}
