// All of the user's notes (id/title/body), read from the IndexedDB cache
// that warmCache() fills right after login — used to resolve [[links]],
// list backlinks and suggest titles. Reloads after a sync or cache warm-up.
import { useEffect, useState } from 'react';
import { NotesCache } from './offline/notesCache';
import { subscribeSync } from './offline/syncManager';

export function useNotesIndex() {
  const [index, setIndex] = useState([]);
  useEffect(() => {
    let alive = true;
    const load = () => NotesCache.listAll()
      .then((xs) => {
        if (alive) setIndex(xs.map(({ id, title, note, updated_at }) => ({ id, title, note, updated_at })));
      })
      .catch(() => {});
    load();
    const off = subscribeSync((e) => { if (e.type === 'done' || e.type === 'warmed') load(); });
    return () => { alive = false; off(); };
  }, []);
  return index;
}
