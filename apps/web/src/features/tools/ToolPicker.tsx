import {
  createContext,
  useContext,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from 'react';
import { KNOWN_TOOLS, ToolMark, toolId, toolName } from '@/features/shell/ToolMark';
import * as m from '@/paraglide/messages.js';

/** The tools the person already connected: offered first (099). */
export const ConnectedTools = createContext<string[]>([]);

const fold = (s: string) =>
  s
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[\s._-]+/gu, '');

interface Option {
  id: string;
  name: string;
  group: 'yours' | 'known' | 'own';
}

/**
 * Choosing a tool (099): the person types, the list narrows, each tool with its own mark; the
 * tools already connected come first; any other name is kept as typed. A combobox, as the ARIA
 * pattern says: arrows move, Enter picks, Escape closes. The input carries the form value.
 */
export function ToolPicker({
  defaultValue = '',
  name = 'provider',
}: Readonly<{ defaultValue?: string; name?: string }>) {
  const connected = useContext(ConnectedTools);
  const [value, setValue] = useState(defaultValue);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const list = useId();
  const input = useRef<HTMLInputElement>(null);

  const options = useMemo<Option[]>(() => {
    const q = fold(value);
    const mine = [...new Set(connected.map(toolId))];
    const all: Option[] = [
      ...mine.map((id) => ({ id, name: toolName(id), group: 'yours' as const })),
      ...KNOWN_TOOLS.filter((id) => !mine.includes(id))
        .map((id) => ({ id, name: toolName(id), group: 'known' as const }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    ];
    // While the field still shows the chosen tool, the whole list stays open to change it.
    const showing = all.some((o) => o.name === value);
    const found = q && !showing ? all.filter((o) => fold(o.name).includes(q)) : all;
    const ranked = [...found].sort(
      (a, b) => Number(!fold(a.name).startsWith(q)) - Number(!fold(b.name).startsWith(q)),
    );
    const exact = all.some((o) => fold(o.name) === q);
    return q && !exact
      ? [...ranked, { id: value.trim(), name: value.trim(), group: 'own' as const }]
      : ranked;
  }, [value, connected]);

  const pick = (o: Option) => {
    setValue(o.name);
    setOpen(false);
    input.current?.focus();
  };
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!open) return setOpen(true);
      const step = e.key === 'ArrowDown' ? 1 : -1;
      setActive((i) => (i + step + options.length) % Math.max(options.length, 1));
    } else if (e.key === 'Enter' && open && options[active]) {
      e.preventDefault();
      pick(options[active]!);
    } else if (e.key === 'Escape' && open) {
      e.preventDefault();
      setOpen(false);
    }
  };
  const current = options[active];
  // The mark shows once the field names a tool Pono knows, not while the person types.
  const known =
    KNOWN_TOOLS.some((id) => toolName(id) === value) ||
    connected.some((p) => toolName(p) === value);

  return (
    <div className="tool-picker">
      <span className="tool-picker-field">
        {known && <ToolMark name={value} size={18} />}
        <input
          ref={input}
          name={name}
          value={value}
          role="combobox"
          aria-expanded={open}
          aria-controls={list}
          aria-autocomplete="list"
          aria-activedescendant={open && current ? `${list}-${active}` : undefined}
          aria-label={m.tools_exception_tool()}
          placeholder={m.tools_picker_placeholder()}
          autoComplete="off"
          spellCheck={false}
          required
          maxLength={60}
          onChange={(e) => {
            setValue(e.target.value);
            setActive(0);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onClick={() => setOpen(true)}
          onBlur={() => setOpen(false)}
          onKeyDown={onKey}
        />
      </span>
      {open && options.length > 0 && (
        <ul
          className="tool-picker-list"
          id={list}
          role="listbox"
          aria-label={m.tools_exception_tool()}
        >
          {options.map((o, i) => {
            const head =
              i === 0 || options[i - 1]!.group !== o.group ? (
                <li className="tool-picker-group" role="presentation" key={`g-${o.group}`}>
                  {o.group === 'yours'
                    ? m.tools_picker_yours()
                    : o.group === 'known'
                      ? m.tools_picker_known()
                      : m.tools_picker_own()}
                </li>
              ) : null;
            return [
              head,
              <li
                key={`${o.group}-${o.id}`}
                id={`${list}-${i}`}
                role="option"
                aria-selected={i === active}
                className={i === active ? 'is-active' : undefined}
                // Pick before the input's blur closes the list.
                onMouseDown={(e) => {
                  e.preventDefault();
                  pick(o);
                }}
                onMouseEnter={() => setActive(i)}
              >
                <ToolMark name={o.group === 'own' ? o.name : o.id} size={20} />
                <span>{o.group === 'own' ? m.tools_picker_use({ name: o.name }) : o.name}</span>
              </li>,
            ];
          })}
        </ul>
      )}
    </div>
  );
}
