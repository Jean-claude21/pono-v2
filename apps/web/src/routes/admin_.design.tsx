import { createFileRoute } from '@tanstack/react-router';
import { useState, type ReactNode } from 'react';
import { Shell } from '@/features/shell/Shell';
import { TaskChecksView } from '@/features/tasks/DecideTask';
import { Icon, PageHead } from '@/features/shell/ui';
import * as m from '@/paraglide/messages.js';
import {
  Button,
  IconButton,
  ProjectMark,
  Segments,
  StateDot,
  StateText,
  Toggle,
  Verdict,
  type Tone,
} from '@/ui/kit';
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandGroupLabel,
  CommandInput,
  CommandItem,
  CommandItemIcon,
  CommandList,
  CommandShortcut,
  Dialog,
  DialogBackdrop,
  DialogContent,
  DialogTitle,
  Drawer,
  DrawerBackdrop,
  DrawerClose,
  DrawerContent,
  DrawerTitle,
  Menu,
  MenuContent,
  MenuItem,
  MenuSeparator,
  MenuTrigger,
  Tabs,
  TabsIndicator,
  TabsList,
  TabsPanel,
  TabsTab,
  Toast,
  ToastAction,
  ToastDescription,
  ToastRegion,
  ToastTitle,
  createToaster,
} from '@/ui/parts';

/** Internal page: every console part in every state, to judge the system in both themes. */
export const Route = createFileRoute('/admin_/design')({
  component: () => (
    <Shell section="admin">
      <DesignSystem />
    </Shell>
  ),
});

const TONES: Tone[] = ['healthy', 'active', 'warning', 'failing', 'idle'];
const toneLabel: Record<Tone, () => string> = {
  healthy: m.ds_tone_healthy,
  active: m.ds_tone_active,
  warning: m.ds_tone_warning,
  failing: m.ds_tone_failing,
  idle: m.ds_tone_idle,
};
const HUES: [string, string][] = [
  ['Struo', '#c2410c'],
  ['Cabinet', '#0f766e'],
  ['Firmo', '#7c3aed'],
  ['Kembo', '#be185d'],
];

function Row({ title, children }: Readonly<{ title: string; children: ReactNode }>) {
  return (
    <section className="ds-row">
      <h2>{title}</h2>
      <div className="ds-items">{children}</div>
    </section>
  );
}

function DesignSystem() {
  const [view, setView] = useState<'list' | 'board' | 'month'>('list');
  const [on, setOn] = useState(true);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [toaster] = useState(() => createToaster());

  return (
    <>
      <PageHead title={m.ds_title()} intro={m.ds_intro()} />
      <div className="ds">
        <Row title={m.ds_buttons()}>
          <Button variant="primary">{m.ds_accept()}</Button>
          <Button>{m.ds_return()}</Button>
          <Button variant="ghost">{m.ds_later()}</Button>
          <Button variant="primary" size="sm">
            {m.ds_accept()}
          </Button>
          <Button size="sm">{m.ds_return()}</Button>
          <Button variant="primary" disabled>
            {m.ds_disabled()}
          </Button>
          <IconButton label={m.ds_search()} shortcut="mod+k">
            <Icon name="search" />
          </IconButton>
          <IconButton label={m.ds_add()} shortcut="c">
            <Icon name="plus" />
          </IconButton>
        </Row>

        <Row title={m.ds_states()}>
          {TONES.map((t) => (
            <StateText key={t} tone={t}>
              {toneLabel[t]()}
            </StateText>
          ))}
          <span className="ds-inline">
            {TONES.map((t) => (
              <StateDot key={t} tone={t} />
            ))}
          </span>
        </Row>

        <Row title={m.ds_verdicts()}>
          <div className="ds-stack">
            {TONES.map((t) => (
              <Verdict key={t} tone={t} head={toneLabel[t]()} facts={m.ds_verdict_facts()} />
            ))}
          </div>
        </Row>

        <Row title={m.ds_projects()}>
          {HUES.map(([name, hue]) => (
            <span key={name} className="ds-inline">
              <ProjectMark name={name} hue={hue} />
              <ProjectMark name={name} hue={hue} small />
              {name}
            </span>
          ))}
        </Row>

        <Row title={m.ds_controls()}>
          <Segments
            label={m.ds_view()}
            value={view}
            onChange={setView}
            items={[
              { value: 'list', label: m.ds_view_list() },
              { value: 'board', label: m.ds_view_board() },
              { value: 'month', label: m.ds_view_month() },
            ]}
          />
          <span className="ds-inline">
            <Toggle label={m.ds_switch()} checked={on} onChange={setOn} />
            {m.ds_switch()}
          </span>
          <span className="ds-inline">
            <Toggle label={m.ds_disabled()} checked={false} disabled />
            {m.ds_disabled()}
          </span>
          <Menu>
            <MenuTrigger className="btn btn-secondary btn-sm">
              {m.ds_menu()} <Icon name="chevron" />
            </MenuTrigger>
            <MenuContent>
              <MenuItem
                value="task"
                onSelect={() => toaster(m.ds_toast_title(), { description: m.ds_toast_body() })}
              >
                <Icon name="plus" /> {m.ds_add()} <kbd>C</kbd>
              </MenuItem>
              <MenuItem value="project">
                <Icon name="folder" /> {m.ds_menu_project()}
              </MenuItem>
              <MenuSeparator />
              <MenuItem value="off" disabled>
                <Icon name="lock" /> {m.ds_disabled()}
              </MenuItem>
            </MenuContent>
          </Menu>
        </Row>

        <Row title={m.ds_tabs()}>
          <Tabs defaultValue="desk" className="ds-tabs">
            <TabsList>
              <TabsTab value="desk">{m.ds_tab_one()}</TabsTab>
              <TabsTab value="plan">{m.ds_tab_two()}</TabsTab>
              <TabsTab value="log">{m.ds_tab_three()}</TabsTab>
              <TabsIndicator />
            </TabsList>
            <TabsPanel value="desk">
              <p className="mute">{m.ds_tab_one()}</p>
            </TabsPanel>
            <TabsPanel value="plan">
              <p className="mute">{m.ds_tab_two()}</p>
            </TabsPanel>
            <TabsPanel value="log">
              <p className="mute">{m.ds_tab_three()}</p>
            </TabsPanel>
          </Tabs>
        </Row>

        <Row title={m.task_checks()}>
          <div className="ds-checks">
            <TaskChecksView
              checks={{
                verdict: 'red',
                shots: 2,
                at: '2026-12-07T20:00:00Z',
                steps: [
                  { step: 'typecheck', status: 'failed', summary: m.ds_check_example_type() },
                  { step: 'build', status: 'passed', summary: '' },
                  { step: 'test', status: 'skipped', summary: '' },
                  { step: 'secrets', status: 'passed', summary: '' },
                  { step: 'design', status: 'warning', summary: m.ds_check_example_design() },
                  { step: 'criteria', status: 'passed', summary: '' },
                ],
              }}
            />
          </div>
        </Row>

        <Row title={m.ds_layers()}>
          <Button onClick={() => setPaletteOpen(true)}>{m.ds_palette()}</Button>
          <Button onClick={() => setDrawerOpen(true)}>{m.ds_drawer()}</Button>
          <Button
            onClick={() =>
              toaster(m.ds_toast_title(), {
                description: m.ds_toast_body(),
                action: { label: m.ds_undo(), onAction: () => {} },
              })
            }
          >
            {m.ds_toast()}
          </Button>
        </Row>
      </div>

      <Dialog open={paletteOpen} onOpenChange={setPaletteOpen}>
        <DialogBackdrop />
        <DialogContent className="ui-dialog">
          <DialogTitle className="sr-only">{m.ds_palette()}</DialogTitle>
          <Command onAction={() => setPaletteOpen(false)}>
            <div className="ui-palette-input">
              <Icon name="search" />
              <CommandInput aria-label={m.ds_search()} placeholder={m.ds_search()} />
            </div>
            <CommandEmpty>{m.ds_empty()}</CommandEmpty>
            <CommandList>
              <CommandGroup>
                <CommandGroupLabel>{m.ds_projects()}</CommandGroupLabel>
                {HUES.map(([name, hue]) => (
                  <CommandItem key={name} value={name}>
                    <CommandItemIcon>
                      <ProjectMark name={name} hue={hue} small />
                    </CommandItemIcon>
                    {name}
                  </CommandItem>
                ))}
                <CommandItem value="add">
                  <CommandItemIcon>
                    <Icon name="plus" />
                  </CommandItemIcon>
                  {m.ds_add()}
                  <CommandShortcut shortcut="c" />
                </CommandItem>
              </CommandGroup>
            </CommandList>
          </Command>
        </DialogContent>
      </Dialog>

      <Drawer side="right" open={drawerOpen} onOpenChange={setDrawerOpen}>
        <DrawerBackdrop />
        <DrawerContent initialFocus="content">
          <div className="ui-dialog-head">
            <DrawerTitle>{m.ds_drawer()}</DrawerTitle>
            <DrawerClose className="ibtn" aria-label={m.ds_close()}>
              ×
            </DrawerClose>
          </div>
          <div className="ui-dialog-body ds-stack">
            <Verdict tone="active" head={toneLabel.active()} facts={m.ds_verdict_facts()} />
            <span className="ds-inline">
              <Button variant="primary">{m.ds_accept()}</Button>
              <Button>{m.ds_return()}</Button>
            </span>
          </div>
        </DrawerContent>
      </Drawer>

      <ToastRegion toaster={toaster}>
        {() => (
          <Toast>
            <div>
              <ToastTitle />
              <ToastDescription />
            </div>
            <ToastAction />
          </Toast>
        )}
      </ToastRegion>
    </>
  );
}
