import { useEffect, useMemo, useRef } from 'react';
import DOMPurify from 'dompurify';
import { marked } from 'marked';
import { EditorState } from '@codemirror/state';
import { EditorView, keymap, lineNumbers, highlightActiveLine } from '@codemirror/view';
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands';
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { markdown } from '@codemirror/lang-markdown';
import { javascript } from '@codemirror/lang-javascript';
import { python } from '@codemirror/lang-python';
import { json } from '@codemirror/lang-json';
import { tags } from '@lezer/highlight';

/** A skill file rendered as a page: Markdown to HTML, cleaned, links opened outside (114). */
export function Markdown({ source }: Readonly<{ source: string }>) {
  const html = useMemo(() => {
    const raw = marked.parse(source, { async: false, gfm: true });
    return DOMPurify.sanitize(raw, { USE_PROFILES: { html: true } });
  }, [source]);
  return (
    <div
      className="prose-skill"
      // The HTML comes from DOMPurify just above: scripts, handlers and frames are removed.
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}

/** Colours from the console's own palette, so a file reads like the rest of Pono. */
const palette = HighlightStyle.define([
  { tag: [tags.keyword, tags.controlKeyword, tags.moduleKeyword], color: 'var(--accent)' },
  { tag: [tags.string, tags.special(tags.string)], color: 'var(--healthy)' },
  { tag: [tags.number, tags.bool, tags.null], color: 'var(--active)' },
  { tag: [tags.comment, tags.lineComment, tags.blockComment], color: 'var(--ink-mute)' },
  { tag: [tags.heading], color: 'var(--ink)', fontWeight: '600' },
  { tag: [tags.strong], fontWeight: '600' },
  { tag: [tags.emphasis], fontStyle: 'italic' },
  { tag: [tags.link, tags.url], color: 'var(--accent)', textDecoration: 'underline' },
  { tag: [tags.monospace], color: 'var(--warning)' },
  { tag: [tags.propertyName, tags.attributeName], color: 'var(--active)' },
  {
    tag: [tags.definition(tags.variableName), tags.function(tags.variableName)],
    color: 'var(--ink)',
  },
]);

function languageOf(path: string) {
  if (/\.(md|markdown)$/i.test(path)) return markdown();
  if (/\.(ts|tsx|mts)$/i.test(path)) return javascript({ typescript: true, jsx: true });
  if (/\.(js|jsx|mjs|cjs)$/i.test(path)) return javascript({ jsx: true });
  if (/\.py$/i.test(path)) return python();
  if (/\.json$/i.test(path)) return json();
  return [];
}

/**
 * A file shown with its colours, or edited (114). Read-only unless `onChange` is given; the editor
 * keeps its own state, and the page reads the text back through `onChange`.
 */
export function CodeFile({
  path,
  value,
  onChange,
  label,
}: Readonly<{ path: string; value: string; onChange?: (text: string) => void; label: string }>) {
  const host = useRef<HTMLDivElement>(null);
  const change = useRef(onChange);
  change.current = onChange;
  const editable = Boolean(onChange);

  useEffect(() => {
    if (!host.current) return;
    const view = new EditorView({
      parent: host.current,
      state: EditorState.create({
        doc: value,
        extensions: [
          lineNumbers(),
          languageOf(path),
          syntaxHighlighting(palette),
          EditorView.lineWrapping,
          EditorState.readOnly.of(!editable),
          EditorView.editable.of(editable),
          EditorView.contentAttributes.of({ 'aria-label': label }),
          ...(editable
            ? [
                history(),
                highlightActiveLine(),
                keymap.of([...defaultKeymap, ...historyKeymap]),
                EditorView.updateListener.of((u) => {
                  if (u.docChanged) change.current?.(u.state.doc.toString());
                }),
              ]
            : []),
        ],
      }),
    });
    return () => view.destroy();
    // A new file or mode builds a new editor; typing never does.
  }, [path, editable, editable ? null : value]);

  return <div ref={host} className={`code-file${editable ? ' editing' : ''}`} />;
}
