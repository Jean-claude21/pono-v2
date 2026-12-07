import { useEffect, useRef } from 'react';

/** Where « G » then a letter goes (065). */
const GO: Record<string, string> = { b: '/', d: '/decide', p: '/planning', j: '/journal' };

function typing(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el) return false;
  return el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName);
}

/**
 * The console's keys (065): Ctrl K anywhere; C, G + letter and ? when no field has the focus and
 * no window is open.
 */
export function useShortcuts(
  on: { palette: () => void; add: () => void; help: () => void; go: (href: string) => void },
  enabled: boolean,
) {
  const handlers = useRef(on);
  handlers.current = on;
  const pending = useRef(0);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        handlers.current.palette();
        return;
      }
      if (!enabled || e.ctrlKey || e.metaKey || e.altKey || typing(e.target)) return;
      const key = e.key.toLowerCase();
      if (Date.now() - pending.current < 1200 && GO[key]) {
        pending.current = 0;
        e.preventDefault();
        handlers.current.go(GO[key]);
        return;
      }
      if (key === 'g') pending.current = Date.now();
      else if (key === 'c') {
        e.preventDefault();
        handlers.current.add();
      } else if (e.key === '?') {
        e.preventDefault();
        handlers.current.help();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [enabled]);
}
