import type { ProjectView } from '@/lib/api';
import * as m from '@/paraglide/messages.js';
import { ProjectMark } from '@/ui/kit';
import { projectHue } from '@/ui/hue';
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandGroupLabel,
  CommandInput,
  CommandItem,
  CommandItemIcon,
  CommandList,
  CommandSeparator,
  CommandShortcut,
  Dialog,
  DialogBackdrop,
  DialogContent,
  DialogTitle,
} from '@/ui/parts';
import { Icon, type IconName } from './ui';

export interface Destination {
  label: string;
  href: string;
  icon: IconName;
  shortcut?: string;
}

export interface PaletteAction {
  id: string;
  label: string;
  icon: IconName;
  shortcut?: string;
  run: () => void;
}

/**
 * Ctrl K (065): one field for an action, a page or a project, on the UI SDK command. The first
 * Escape clears the search, the second closes; focus goes back where it was.
 */
export function Palette({
  open,
  onOpenChange,
  actions,
  pages,
  projects,
}: Readonly<{
  open: boolean;
  onOpenChange: (open: boolean) => void;
  actions: PaletteAction[];
  pages: Destination[];
  projects: ProjectView[];
}>) {
  const run = (value: string) => {
    onOpenChange(false);
    const action = actions.find((a) => `a:${a.id}` === value);
    if (action) return action.run();
    if (value.startsWith('go:')) window.location.assign(value.slice(3));
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogBackdrop />
      <DialogContent className="ui-dialog">
        <DialogTitle className="sr-only">{m.palette_label()}</DialogTitle>
        <Command onAction={run}>
          <div className="ui-palette-input">
            <Icon name="search" />
            <CommandInput aria-label={m.palette_label()} placeholder={m.palette_placeholder()} />
          </div>
          <CommandEmpty>{m.palette_empty()}</CommandEmpty>
          <CommandList>
            <CommandGroup>
              <CommandGroupLabel>{m.palette_actions()}</CommandGroupLabel>
              {actions.map((a) => (
                <CommandItem key={a.id} value={`a:${a.id}`}>
                  <CommandItemIcon>
                    <Icon name={a.icon} />
                  </CommandItemIcon>
                  {a.label}
                  {a.shortcut && <CommandShortcut shortcut={a.shortcut} />}
                </CommandItem>
              ))}
            </CommandGroup>
            <CommandSeparator />
            <CommandGroup>
              <CommandGroupLabel>{m.palette_go()}</CommandGroupLabel>
              {pages.map((p) => (
                <CommandItem key={p.href} value={`go:${p.href}`}>
                  <CommandItemIcon>
                    <Icon name={p.icon} />
                  </CommandItemIcon>
                  {p.label}
                  {p.shortcut && <CommandShortcut shortcut={p.shortcut} />}
                </CommandItem>
              ))}
            </CommandGroup>
            {projects.length > 0 && (
              <>
                <CommandSeparator />
                <CommandGroup>
                  <CommandGroupLabel>{m.palette_kind_project()}</CommandGroupLabel>
                  {projects.map((p) => (
                    <CommandItem
                      key={p.id}
                      value={`go:/projects/${p.id}`}
                      keywords={[p.repository]}
                    >
                      <CommandItemIcon>
                        <ProjectMark name={p.name} hue={projectHue(p.id)} small />
                      </CommandItemIcon>
                      {p.name}
                    </CommandItem>
                  ))}
                </CommandGroup>
              </>
            )}
          </CommandList>
        </Command>
        <div className="ui-palette-foot">
          <span>
            <kbd>↑</kbd> <kbd>↓</kbd> {m.palette_move()}
          </span>
          <span>
            <kbd>↵</kbd> {m.palette_open()}
          </span>
          <span>
            <kbd>{m.key_escape()}</kbd> {m.palette_escape()}
          </span>
        </div>
      </DialogContent>
    </Dialog>
  );
}
