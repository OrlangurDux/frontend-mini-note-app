// ⌘K / Ctrl+K anywhere in the app: create an empty note and open it in the
// editor — the landing page's "Press ⌘ K. A new note opens. Start typing."
import { useEffect, useRef } from 'react';
import { useRouter } from 'next/router';
import { useAuth } from '../contexts/AuthContext';
import * as notesApi from '../lib/api/notes';

export function QuickNoteShortcut({ t }) {
  const router = useRouter();
  const { isAuthenticated } = useAuth();
  const busy = useRef(false);
  const tRef = useRef(t);
  tRef.current = t;

  useEffect(() => {
    if (!isAuthenticated) return undefined;
    const onKeyDown = async (e) => {
      // e.code, not e.key: on a Russian layout the K key types "л".
      if (e.code !== 'KeyK' || !(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey || e.defaultPrevented) return;
      // While an editor is open ⌘K belongs to it (insert link), and starting
      // a new note would drop the draft being written.
      if (document.querySelector('.ProseMirror, .mdxeditor')) return;
      e.preventDefault(); // browsers use it to focus the search bar
      if (busy.current) return;
      busy.current = true;
      try {
        const res = await notesApi.createNote({ title: tRef.current.nUntitled, note: '', categoryId: '', status: 'draft' });
        const id = res?.data?.id;
        if (id) router.push('/notes/' + encodeURIComponent(id) + '?edit=1');
      } catch (err) {
        /* offline-aware createNote rarely throws; nothing sensible to show from a shortcut */
      } finally {
        busy.current = false;
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isAuthenticated, router]);

  return null;
}
