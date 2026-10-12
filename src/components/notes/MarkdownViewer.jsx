// Read-only rendering of a note's markdown (react-markdown, not either
// editor's own read-only mode — MDXEditor's guidance is explicit that
// `readOnly` isn't meant for plain content display). GFM (tables, task
// lists, strikethrough, autolinks) + syntax highlighting for fenced code,
// styled from the MUI palette so light/dark follow the app theme.
import { useState, useMemo, useContext, createContext, Children, isValidElement } from 'react';
import Link from 'next/link';
import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import rehypeHighlight from 'rehype-highlight';
import { alpha } from '@mui/material/styles';
import { stripBrPlaceholders, toggleTaskAt } from '../../lib/markdownClean';
import { remarkWikiLinks, buildTitleMap, unescapeWikiLinks } from '../../lib/wikilinks';

// Source offset of the task <li> being rendered, so its checkbox (rendered
// deeper, inside the item's paragraph when the list is loose) knows which
// `[ ]` in the markdown it stands for.
const TaskOffsetContext = createContext(null);

const MONO = "'JetBrains Mono', monospace";

// highlight.js token classes → colours. Two small palettes (GitHub-like)
// instead of importing one of hljs' stylesheets, which can't follow the
// app's light/dark switch.
function hljsSx(dark) {
  const c = dark
    ? { kw: '#ff7b72', str: '#a5d6ff', num: '#79c0ff', com: '#8b949e', fn: '#d2a8ff', attr: '#7ee787', var: '#ffa657' }
    : { kw: '#cf222e', str: '#0a3069', num: '#0550ae', com: '#6e7781', fn: '#8250df', attr: '#116329', var: '#953800' };
  return {
    '& .hljs-keyword, & .hljs-doctag, & .hljs-meta .hljs-keyword, & .hljs-selector-tag': { color: c.kw },
    '& .hljs-string, & .hljs-regexp, & .hljs-meta .hljs-string': { color: c.str },
    '& .hljs-number, & .hljs-literal, & .hljs-symbol, & .hljs-bullet': { color: c.num },
    '& .hljs-comment, & .hljs-quote': { color: c.com, fontStyle: 'italic' },
    '& .hljs-title, & .hljs-title.function_, & .hljs-section': { color: c.fn },
    '& .hljs-built_in, & .hljs-type, & .hljs-title.class_': { color: c.var },
    '& .hljs-attr, & .hljs-attribute, & .hljs-name, & .hljs-selector-class, & .hljs-selector-id': { color: c.attr },
    '& .hljs-variable, & .hljs-template-variable, & .hljs-params': { color: c.var },
    '& .hljs-addition': { color: c.attr },
    '& .hljs-deletion': { color: c.kw },
    '& .hljs-emphasis': { fontStyle: 'italic' },
    '& .hljs-strong': { fontWeight: 700 },
  };
}

function nodeText(node) {
  if (node == null || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(nodeText).join('');
  if (isValidElement(node)) return nodeText(node.props.children);
  return '';
}

function CodeBlock({ children, t }) {
  const [copied, setCopied] = useState(false);
  const code = Children.toArray(children).find(isValidElement);
  const lang = /language-([\w-]+)/.exec(code?.props?.className || '')?.[1];
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(nodeText(code).replace(/\n$/, ''));
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch (e) { /* clipboard blocked (insecure context / permissions) — nothing to do */ }
  };
  return (
    <Box className="md-code" sx={{ position: 'relative', my: 2 }}>
      <Box className="md-code-bar" sx={{
        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        px: 1.5, py: 0.5, fontFamily: MONO, fontSize: 12, color: 'text.secondary',
        borderBottom: 1, borderColor: 'divider',
      }}>
        <span>{lang || ''}</span>
        <Box component="button" type="button" onClick={copy} sx={{
          font: 'inherit', color: 'inherit', background: 'none', border: 0, cursor: 'pointer',
          borderRadius: 0.5, px: 0.75, py: 0.25, '&:hover': { color: 'text.primary', bgcolor: 'action.hover' },
        }}>{copied ? t.nCopied : t.nCopy}</Box>
      </Box>
      <pre>{children}</pre>
    </Box>
  );
}

const proseSx = (theme) => {
  const dark = theme.palette.mode === 'dark';
  return {
    fontSize: 15, lineHeight: 1.75, color: 'text.primary', wordBreak: 'break-word',
    '& > *:first-of-type': { mt: 0 },
    '& > *:last-child': { mb: 0 },
    '& p': { m: '0 0 1em' },
    '& h1, & h2, & h3, & h4': { fontWeight: 700, lineHeight: 1.3, letterSpacing: '-0.01em', m: '1.6em 0 0.5em' },
    '& h1': { fontSize: '1.7em', pb: '0.3em', borderBottom: 1, borderColor: 'divider' },
    '& h2': { fontSize: '1.4em', pb: '0.25em', borderBottom: 1, borderColor: 'divider' },
    '& h3': { fontSize: '1.15em' },
    '& h4': { fontSize: '1em', color: 'text.secondary' },
    '& a': { color: 'primary.main', textDecoration: 'none', '&:hover': { textDecoration: 'underline' } },
    // [[note links]]: a pill for existing notes, muted dashed text otherwise.
    '& a.wikilink': {
      px: '0.45em', py: '0.1em', borderRadius: '6px', fontWeight: 500,
      bgcolor: alpha(theme.palette.primary.main, dark ? 0.16 : 0.1),
      '&:hover': { textDecoration: 'none', bgcolor: alpha(theme.palette.primary.main, dark ? 0.26 : 0.18) },
    },
    '& .wikilink-missing': {
      fontStyle: 'normal', color: 'text.disabled', borderBottom: '1px dashed', borderColor: 'text.disabled',
    },
    '& strong': { fontWeight: 650 },
    '& hr': { border: 0, borderTop: 1, borderColor: 'divider', my: 3 },
    '& img': { maxWidth: '100%', borderRadius: 1.5 },
    // Quote: a tinted panel with an accent bar, upright text — italic body
    // copy in a long quote is hard to read.
    '& blockquote': {
      m: '0 0 1em', px: 2, py: 0.5, borderLeft: '4px solid', borderColor: 'primary.main',
      bgcolor: alpha(theme.palette.primary.main, dark ? 0.1 : 0.06),
      borderRadius: '0 8px 8px 0', color: 'text.secondary',
      '& > :last-child': { mb: 0 },
    },
    '& ul, & ol': { pl: 3, m: '0 0 1em' },
    '& li': { mb: 0.25 },
    '& li > p': { mb: 0.25 },
    '& ul ul, & ol ol, & ul ol, & ol ul': { mb: 0, mt: 0.25 },
    // GFM task list items
    '& li.task-list-item': { listStyle: 'none', ml: -3 },
    '& li.task-list-item input': { mr: 1, accentColor: theme.palette.primary.main, verticalAlign: 'middle' },
    '& li.task-list-item input:not(:disabled)': { cursor: 'pointer', width: 16, height: 16 },
    '& li.task-list-item.is-done > :not(ul):not(ol), & li.task-list-item.is-done > p': { color: 'text.disabled' },
    // Inline code: chip. Reset inside fenced blocks.
    '& :not(pre) > code': {
      fontFamily: MONO, fontSize: '0.88em', px: '0.4em', py: '0.15em', borderRadius: '6px',
      bgcolor: dark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.06)',
    },
    '& .md-code': {
      border: 1, borderColor: 'divider', borderRadius: 2, overflow: 'hidden',
      bgcolor: dark ? '#0d1117' : '#f6f8fa',
    },
    '& .md-code pre': { m: 0, p: 1.5, overflowX: 'auto' },
    '& .md-code pre code': { fontFamily: MONO, fontSize: 13, lineHeight: 1.6, bgcolor: 'transparent', p: 0, display: 'block' },
    ...hljsSx(dark),
    '& table': {
      display: 'block', overflowX: 'auto', borderCollapse: 'separate', borderSpacing: 0, width: 'max-content', maxWidth: '100%',
      m: '0 0 1em', border: 1, borderColor: 'divider', borderRadius: 2,
    },
    '& th, & td': { px: 1.5, py: 0.75, textAlign: 'left', borderBottom: 1, borderColor: 'divider' },
    '& tr:last-child td': { borderBottom: 0 },
    '& th': { fontWeight: 650, bgcolor: 'action.hover' },
    '& tbody tr:nth-of-type(even) td': { bgcolor: alpha(theme.palette.text.primary, 0.025) },
  };
};

// `onToggleTask(nextMarkdown)` makes the checkboxes clickable: the parent
// persists the new text. Without it they stay read-only.
export function MarkdownViewer({ value, t, onToggleTask, notesIndex }) {
  const titleMap = useMemo(() => buildTitleMap(notesIndex || []), [notesIndex]);
  if (!value) return <Typography variant="body2" color="text.secondary">—</Typography>;
  // Offsets from react-markdown refer to this exact string, so toggling
  // works on it (and, being br-cleaned, saves it that way).
  const source = unescapeWikiLinks(stripBrPlaceholders(value));
  return (
    <Box sx={proseSx}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm, [remarkWikiLinks, { titleMap }]]}
        // `detect` is off: untagged fences stay plain instead of being
        // guessed (and often mis-coloured) as some random language.
        rehypePlugins={[[rehypeHighlight, { detect: false, ignoreMissing: true }]]}
        components={{
          pre: ({ children }) => <CodeBlock t={t}>{children}</CodeBlock>,
          a: ({ href, className, children }) => {
            // In-app links (note links) navigate client-side.
            if (href && href.startsWith('/notes/')) return <Link href={href} className={className}>{children}</Link>;
            const external = /^https?:\/\//i.test(href || '');
            return <a href={href} {...(external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}>{children}</a>;
          },
          li: ({ node, className, children, checked, ...rest }) => {
            const isTask = /task-list-item/.test(className || '');
            const offset = isTask ? node?.position?.start?.offset ?? null : null;
            const done = isTask && node?.children?.some((c) => c.tagName === 'input' && c.properties?.checked);
            return (
              <TaskOffsetContext.Provider value={offset}>
                <li className={[className, done ? 'is-done' : ''].filter(Boolean).join(' ') || undefined}>{children}</li>
              </TaskOffsetContext.Provider>
            );
          },
          input: (props) => <TaskCheckbox {...props} source={source} onToggleTask={onToggleTask} />,
        }}
      >{source}</ReactMarkdown>
    </Box>
  );
}

function TaskCheckbox({ node, source, onToggleTask, type, checked, disabled }) {
  const offset = useContext(TaskOffsetContext);
  if (type !== 'checkbox') return <input type={type} checked={checked} disabled={disabled} readOnly />;
  const interactive = !!onToggleTask && offset != null;
  return (
    <input type="checkbox" checked={!!checked} disabled={!interactive}
      onChange={(e) => {
        const next = toggleTaskAt(source, offset, e.target.checked);
        if (next != null) onToggleTask(next);
      }} />
  );
}
