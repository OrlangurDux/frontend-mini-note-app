// WYSIWYG markdown editor for the note body, bound to a plain markdown
// string (`value`/`onChange`) so the rest of the app (backend, search,
// plain-text preview) keeps working with markdown text regardless of what
// renders it. Editing goes through either MDXEditor (Lexical-based) or
// Milkdown (ProseMirror-based), user's choice; both read and write the same
// markdown string, so switching mid-edit just remounts the other editor on
// the current draft. Read-only rendering lives in MarkdownViewer.jsx.
import { useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import ToggleButton from '@mui/material/ToggleButton';
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup';
import { MarkdownViewer } from './MarkdownViewer';
import { WikiLinkPicker } from './WikiLinkPicker';
import { Prefs } from '../../lib/prefs';

const loading = () => <Box sx={{ p: 2, minHeight: 280, color: 'text.secondary', fontSize: 14 }}>…</Box>;

const MdxEditor = dynamic(
  () => import('./MarkdownEditorEditable').then((m) => m.MarkdownEditorEditable),
  { ssr: false, loading },
);
const MilkdownEditor = dynamic(
  () => import('./MilkdownEditorEditable').then((m) => m.MilkdownEditorEditable),
  { ssr: false, loading },
);

const ENGINES = ['mdx', 'milkdown'];

function EditableMarkdown({ t, mode, value, onChange, placeholder, notesIndex, noteId }) {
  // Same SSR-safe pattern as the notes grid/list view: render the default
  // first, switch to the stored choice after mount. Persisted via Prefs, so
  // it's only remembered across visits if the "preferences" cookie category
  // was accepted.
  const [engine, setEngineState] = useState('mdx');
  useEffect(() => {
    const stored = Prefs.get('editor', 'mdx');
    if (ENGINES.includes(stored)) setEngineState(stored);
  }, []);
  const setEngine = (v) => { setEngineState(v); Prefs.set('editor', v); };

  const Editor = engine === 'milkdown' ? MilkdownEditor : MdxEditor;
  return (
    <Stack spacing={1}>
      <Stack direction="row" alignItems="center" justifyContent="space-between" spacing={1}>
        <Typography variant="caption" color="text.secondary">{t.nWikiHint}</Typography>
        <Stack direction="row" alignItems="center" spacing={1}>
        <Typography variant="caption" color="text.secondary">{t.nEditorLabel}</Typography>
        <ToggleButtonGroup value={engine} exclusive size="small" onChange={(_, v) => v && setEngine(v)}
          sx={{ '& .MuiToggleButton-root': { textTransform: 'none', px: 1.5, py: 0.25, fontSize: 12.5 } }}>
          <ToggleButton value="mdx">MDXEditor</ToggleButton>
          <ToggleButton value="milkdown">Milkdown</ToggleButton>
        </ToggleButtonGroup>
        </Stack>
      </Stack>
      <WikiLinkPicker t={t} index={notesIndex || []} excludeId={noteId}>
        <Editor key={engine} mode={mode} value={value} onChange={onChange} placeholder={placeholder} />
      </WikiLinkPicker>
    </Stack>
  );
}

export function MarkdownEditor({ t, mode, value, onChange, placeholder, editable = true, onToggleTask, notesIndex, noteId }) {
  if (!editable) return <MarkdownViewer t={t} value={value} onToggleTask={onToggleTask} notesIndex={notesIndex} />;
  return <EditableMarkdown t={t} mode={mode} value={value} onChange={onChange} placeholder={placeholder} notesIndex={notesIndex} noteId={noteId} />;
}
