// Wraps a contenteditable markdown editor (MDXEditor or Milkdown — it only
// looks at the DOM selection, so it works with both) and, after the user
// types `[[`, suggests note titles; picking one replaces `[[query` with
// `[[Title]]`.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Box from '@mui/material/Box';
import Paper from '@mui/material/Paper';
import Popper from '@mui/material/Popper';
import MenuList from '@mui/material/MenuList';
import MenuItem from '@mui/material/MenuItem';
import { titleKey } from '../../lib/wikilinks';

const TRIGGER = /\[\[([^[\]\n]{0,60})$/;
const MAX = 8;

export function WikiLinkPicker({ t, index, excludeId, children }) {
  const hostRef = useRef(null);
  const [trigger, setTrigger] = useState(null); // { query, rect }
  const [active, setActive] = useState(0);
  const dismissed = useRef(false); // Esc pressed: stay closed until `[[` is left

  const matches = useMemo(() => {
    if (!trigger) return [];
    const q = titleKey(trigger.query);
    return index
      .filter((n) => n.id !== excludeId && n.title && (!q || titleKey(n.title).includes(q)))
      .sort((a, b) => {
        const as = titleKey(a.title).startsWith(q) ? 0 : 1;
        const bs = titleKey(b.title).startsWith(q) ? 0 : 1;
        return as - bs || new Date(b.updated_at || 0) - new Date(a.updated_at || 0);
      })
      .slice(0, MAX);
  }, [trigger, index, excludeId]);

  // Look at the caret on every selection change (typing, arrows, clicks).
  useEffect(() => {
    const onSelection = () => {
      const host = hostRef.current;
      const sel = window.getSelection();
      const node = sel && sel.anchorNode;
      if (!host || !sel.isCollapsed || !node || node.nodeType !== 3 || !host.contains(node)
          || node.parentElement?.closest('code, pre')) {
        dismissed.current = false;
        setTrigger(null);
        return;
      }
      const m = TRIGGER.exec(node.textContent.slice(0, sel.anchorOffset));
      if (!m) { dismissed.current = false; setTrigger(null); return; }
      if (dismissed.current) return;
      let rect = sel.getRangeAt(0).getBoundingClientRect();
      if (!rect.width && !rect.height) rect = node.parentElement.getBoundingClientRect();
      setTrigger((prev) => {
        if (prev && prev.query === m[1] && prev.rect.top === rect.top && prev.rect.left === rect.left) return prev;
        return { query: m[1], rect };
      });
      setActive(0);
    };
    document.addEventListener('selectionchange', onSelection);
    return () => document.removeEventListener('selectionchange', onSelection);
  }, []);

  const pick = useCallback((note) => {
    const sel = window.getSelection();
    const node = sel.anchorNode;
    if (!node || node.nodeType !== 3 || !trigger) return;
    // Select exactly the `[[query` just before the caret, then type over it.
    const end = sel.anchorOffset;
    const range = document.createRange();
    range.setStart(node, Math.max(0, end - (trigger.query.length + 2)));
    range.setEnd(node, end);
    sel.removeAllRanges();
    sel.addRange(range);
    document.execCommand('insertText', false, '[[' + note.title.trim() + ']]');
    setTrigger(null);
  }, [trigger]);

  const open = !!trigger && matches.length > 0 && !dismissed.current;

  const onKeyDownCapture = (e) => {
    if (!open) return;
    const stop = () => { e.preventDefault(); e.stopPropagation(); };
    if (e.key === 'ArrowDown') { stop(); setActive((i) => (i + 1) % matches.length); }
    else if (e.key === 'ArrowUp') { stop(); setActive((i) => (i - 1 + matches.length) % matches.length); }
    else if (e.key === 'Enter' || e.key === 'Tab') { stop(); pick(matches[Math.min(active, matches.length - 1)]); }
    else if (e.key === 'Escape') { stop(); dismissed.current = true; setTrigger(null); }
  };

  return (
    <Box ref={hostRef} onKeyDownCapture={onKeyDownCapture}>
      {children}
      <Popper open={open} placement="bottom-start" sx={{ zIndex: (theme) => theme.zIndex.modal + 1 }}
        anchorEl={trigger ? { getBoundingClientRect: () => trigger.rect } : null}>
        <Paper elevation={8} sx={{ mt: 0.5, minWidth: 220, maxWidth: 340, borderRadius: 2, border: 1, borderColor: 'divider' }}
          // Keep the editor focused (and its selection) while clicking.
          onMouseDown={(e) => e.preventDefault()}>
          <MenuList dense disablePadding sx={{ py: 0.5 }} aria-label={t.nWikiHint}>
            {matches.map((n, i) => (
              <MenuItem key={n.id} selected={i === active} onClick={() => pick(n)} onMouseEnter={() => setActive(i)}
                sx={{ fontSize: 14, whiteSpace: 'normal', mx: 0.5, borderRadius: 1.5 }}>
                {n.title}
              </MenuItem>
            ))}
          </MenuList>
        </Paper>
      </Popper>
    </Box>
  );
}
