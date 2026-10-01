// Milkdown (Crepe) variant of the note body editor — loaded client-only via
// `next/dynamic({ ssr: false })` from MarkdownEditor.jsx, same as the
// MDXEditor variant, since ProseMirror needs the DOM to initialize.
import { useEffect, useRef } from 'react';
import { Crepe } from '@milkdown/crepe';
import { remarkPreserveEmptyLinePlugin } from '@milkdown/kit/preset/commonmark';
import { stripBrPlaceholders } from '../../lib/markdownClean';
import '@milkdown/crepe/theme/common/style.css';
import '@milkdown/crepe/theme/frame.css';
import Box from '@mui/material/Box';
import { alpha } from '@mui/material/styles';

// Crepe themes are just CSS variables on `.milkdown`. Instead of switching
// between its own grey frame/frame-dark stylesheets (both target the same
// selector, so they can't be loaded side by side), the variables are
// mapped onto the app's MUI palette — one code path for light and dark,
// and the editor matches the rest of the UI instead of Crepe's defaults.
function crepeThemeSx(theme) {
  const p = theme.palette;
  return {
    '--crepe-color-background': p.background.paper,
    '--crepe-color-on-background': p.text.primary,
    '--crepe-color-surface': p.background.paper,
    '--crepe-color-surface-low': p.background.default,
    '--crepe-color-on-surface': p.text.primary,
    '--crepe-color-on-surface-variant': p.text.secondary,
    '--crepe-color-outline': p.divider,
    '--crepe-color-primary': p.primary.main,
    '--crepe-color-secondary': alpha(p.primary.main, 0.16),
    '--crepe-color-on-secondary': p.text.primary,
    '--crepe-color-inverse': p.text.primary,
    '--crepe-color-on-inverse': p.background.paper,
    '--crepe-color-inline-code': p.error.main,
    '--crepe-color-error': p.error.main,
    '--crepe-color-hover': p.action.hover,
    '--crepe-color-selected': p.action.selected,
    '--crepe-color-inline-area': p.action.hover,
    '--crepe-font-title': theme.typography.fontFamily,
    '--crepe-font-default': theme.typography.fontFamily,
    '--crepe-font-code': "'JetBrains Mono', monospace",
    '--crepe-base-font-size': '15px',
  };
}

export function MilkdownEditorEditable({ value, onChange, placeholder }) {
  const hostRef = useRef(null);
  const onChangeRef = useRef(onChange);
  useEffect(() => { onChangeRef.current = onChange; });

  // Mount once: Crepe reads `defaultValue` a single time at creation. That's
  // enough here — the editor is remounted whenever editing starts or the
  // user switches editors, and nothing else pushes new content in while
  // it's open. Each mount gets its own container element so React Strict
  // Mode's dev-only mount→unmount→mount can't leave two editors stacked in
  // the same node while the first one's async create/destroy is in flight.
  useEffect(() => {
    const el = document.createElement('div');
    hostRef.current.appendChild(el);
    const crepe = new Crepe({
      root: el,
      defaultValue: stripBrPlaceholders(value) || '',
      features: {
        // No upload endpoint on the backend — images would be saved as
        // blob: URLs that break after a reload.
        [Crepe.Feature.ImageBlock]: false,
        // The read-only view (react-markdown) doesn't render math, so a
        // formula would show in the editor but come out as raw $…$ text.
        [Crepe.Feature.Latex]: false,
      },
      featureConfigs: {
        [Crepe.Feature.Placeholder]: { text: placeholder, mode: 'doc' },
      },
    });
    // By default an empty paragraph is serialized as a literal `<br />`
    // line so blank lines survive a round trip. That's not plain markdown —
    // any other renderer (including the read-only view) prints it as text —
    // so the preset's "preserve empty line" plugin is dropped: blank lines
    // collapse into ordinary paragraph separation, like in any .md file.
    // Notes already saved with the placeholder are cleaned on load and save.
    crepe.editor.remove(remarkPreserveEmptyLinePlugin);
    crepe.on((listener) => {
      listener.markdownUpdated((_ctx, markdown, prevMarkdown) => {
        if (markdown !== prevMarkdown) onChangeRef.current(stripBrPlaceholders(markdown));
      });
    });
    const created = crepe.create();
    return () => {
      el.remove();
      created.then(() => crepe.destroy());
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <Box ref={hostRef} sx={(theme) => ({
      // No `overflow: hidden` here: Crepe's slash menu and selection
      // toolbar are positioned inside this box and would get clipped at its
      // edge. The editor's own background takes the rounded corners instead
      // — outer radius (borderRadius: 2 → 2 × shape.borderRadius) minus the
      // 1px border, or its square corners paint over the border's curve.
      border: 1, borderColor: 'divider', borderRadius: 2,
      '& .milkdown': { ...crepeThemeSx(theme), borderRadius: `${theme.shape.borderRadius * 2 - 1}px` },
      // Crepe reserves 120px on each side for its block handle ("+" menu +
      // drag grip). It only needs the left gutter: the handle measures 66px
      // and sits 16px left of the text, so 92px fits it inside the frame
      // with a little air instead of clipping the "+" button at the edge.
      '& .milkdown .ProseMirror': { minHeight: 280, padding: '20px 32px 24px 92px' },
      // Match heading scale/weight to the read-only view (react-markdown in
      // MarkdownEditor.jsx), so a note doesn't change look between modes.
      '& .milkdown .ProseMirror h1': { fontWeight: 700, fontSize: '1.7em' },
      '& .milkdown .ProseMirror h2': { fontWeight: 700, fontSize: '1.35em' },
      '& .milkdown .ProseMirror h3': { fontWeight: 600, fontSize: '1.15em' },
    })} />
  );
}
