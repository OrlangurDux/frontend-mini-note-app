// Drains the mutation queue against the real API once connectivity is
// back, and does the initial full-cache warm-up so offline search/browse
// has something to work with. Talks to notesRemote/categoriesRemote
// directly (never the offline-aware lib/api/notes|categories.js) to avoid
// re-queuing its own replayed writes.
import * as notesRemote from '../api/notesRemote';
import * as categoriesRemote from '../api/categoriesRemote';
import { NotesCache, remapCategoryRefs } from './notesCache';
import { CategoriesCache, remapParentRefs } from './categoriesCache';
import { listMutationsOrdered, removeMutation, setMutationConflicted, remapMutationId, remapMutationForeignKey } from './mutationQueue';
import { isNetworkError } from './offlineApi';
import { isLocalId } from './idGen';

const listeners = new Set();
function emit(event) {
  listeners.forEach((fn) => {
    try { fn(event); } catch (e) { /* a bad listener shouldn't break sync */ }
  });
}
export function subscribeSync(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

let draining = false;
let cancelRequested = false;
export function isSyncing() { return draining; }

// Used by sign-out: stop after the request in flight and wait (bounded)
// until the drain has really finished, so it can't touch the cache after
// that has been wiped.
export async function cancelSync(maxWaitMs = 4000) {
  cancelRequested = true;
  const until = Date.now() + maxWaitMs;
  while (draining && Date.now() < until) await new Promise((r) => setTimeout(r, 50));
}

async function replay(m) {
  if (m.entity === 'note') {
    if (m.op === 'create') return notesRemote.createNote(m.payload);
    if (m.op === 'update') return notesRemote.updateNote(m.id, m.payload);
    if (m.op === 'favorite') return notesRemote.toggleFavorite(m.id);
    return notesRemote.deleteNote(m.id);
  }
  if (m.op === 'create') return categoriesRemote.createCategory(m.payload);
  if (m.op === 'update') return categoriesRemote.updateCategory(m.id, m.payload);
  return categoriesRemote.deleteCategory(m.id);
}

async function afterCreateSuccess(m, res) {
  const newId = res?.data?.id;
  if (!newId) return;
  const cache = m.entity === 'note' ? NotesCache : CategoriesCache;
  await cache.putOne({ ...res.data, _dirty: false, _deleted: false });
  // Leave a redirect stub at the old local:<uuid> key instead of just
  // removing it — the UI may still be sitting on a /notes/local:<uuid>
  // URL (opened right after offline creation) when this sync runs in the
  // background, and would otherwise fire the next read/write against an
  // id the server never heard of. resolveRedirectedId() in offlineApi.js
  // follows this before every getNote/updateNote/deleteNote call.
  await cache.putOne({ id: m.id, _deleted: true, _redirectTo: newId });
  await remapMutationId(m.entity, m.id, newId);
  if (m.entity === 'category') {
    await remapMutationForeignKey('note', 'categoryId', m.id, newId);
    await remapMutationForeignKey('category', 'parentId', m.id, newId);
    await remapCategoryRefs(m.id, newId);
    await remapParentRefs(m.id, newId);
  }
}

// §7.3: a queued note `update` is only safe to send if the server copy
// hasn't moved since the local one was last in sync with it. `GET` first
// and compare `updated_at` against `_baselineUpdatedAt`; a mismatch means
// somebody else edited the note — park the mutation instead of silently
// overwriting their work.
async function checkNoteUpdateConflict(m) {
  if (m.entity !== 'note' || m.op !== 'update' || isLocalId(m.id)) return null;
  const cached = await NotesCache.getOne(m.id);
  const baseline = cached?._baselineUpdatedAt;
  if (!baseline) return null; // never saw a server version — nothing to compare
  const res = await notesRemote.getNote(m.id);
  const serverNote = res?.data;
  if (!serverNote || serverNote.updated_at === baseline) return null;
  return serverNote;
}

// PUT/toggle responses on this backend are just status strings — the real
// record (incl. the server-assigned `updated_at` that becomes the next
// conflict baseline) needs a follow-up GET. Without it the baseline stays
// pre-write and the next offline edit on this note false-conflicts.
async function refreshNoteBaseline(id) {
  try {
    const res = await notesRemote.getNote(id);
    const srv = res?.data;
    if (!srv) return;
    const existing = await NotesCache.getOne(id);
    // §5.4: PUT zeroes `created_at` on the server — keep the local one.
    const created = srv.created_at && srv.created_at !== '0001-01-01T00:00:00Z' ? srv.created_at : existing?.created_at;
    await NotesCache.putOne({ ...srv, created_at: created ?? srv.created_at, _dirty: false, _deleted: false, _baselineUpdatedAt: srv.updated_at });
  } catch (e) { /* best-effort — fullResync heals it later */ }
}

async function afterUpdateSuccess(m, res) {
  const cache = m.entity === 'note' ? NotesCache : CategoriesCache;
  const existing = await cache.getOne(m.id);
  // PUT responses on this backend are sometimes just a status string, not
  // the record — never spread that blindly (see notes.js updateNote).
  const serverData = res?.data && typeof res.data === 'object' ? res.data : {};
  await cache.putOne({ ...(existing || {}), ...serverData, id: m.id, _dirty: false, _deleted: false });
  if (m.entity === 'note') await refreshNoteBaseline(m.id);
}

async function afterDeleteSuccess(m) {
  const cache = m.entity === 'note' ? NotesCache : CategoriesCache;
  await cache.removeOne(m.id);
}

// The `favorite` flag was already flipped optimistically in the cache when
// the toggle was queued — but the server-side toggle bumped `updated_at`,
// so the baseline must be refreshed or the next queued edit on this note
// would false-conflict.
async function afterFavoriteSuccess(m) {
  const existing = await NotesCache.getOne(m.id);
  if (existing) await NotesCache.putOne({ ...existing, _dirty: false });
  await refreshNoteBaseline(m.id);
}

export async function drainQueue() {
  if (draining) return;
  draining = true;
  cancelRequested = false;
  emit({ type: 'start' });
  try {
    for (;;) {
      if (cancelRequested) return;
      const queue = await listMutationsOrdered();
      const m = queue.find((x) => !x.conflicted);
      if (!m) break;
      try {
        const conflict = await checkNoteUpdateConflict(m);
        if (conflict) {
          // §7.3: don't send the PUT — park the mutation, pin the server
          // snapshot on the local record and let the user choose.
          await setMutationConflicted(m.seq, true);
          const cached = await NotesCache.getOne(m.id);
          await NotesCache.putOne({ ...(cached || { id: m.id }), _conflict: { server: conflict, seq: m.seq }, _dirty: true });
          emit({ type: 'conflict', entity: m.entity, id: m.id });
          continue;
        }
        const res = await replay(m);
        if (m.op === 'create') await afterCreateSuccess(m, res);
        else if (m.op === 'update') await afterUpdateSuccess(m, res);
        else if (m.op === 'favorite') await afterFavoriteSuccess(m);
        else await afterDeleteSuccess(m);
        await removeMutation(m.seq);
        emit({ type: 'progress', remaining: queue.length - 1 });
      } catch (err) {
        if (isNetworkError(err)) {
          emit({ type: 'paused' });
          return; // offline again — leave the rest queued for next reconnect
        }
        // Genuine server-side rejection (validation error, already-deleted
        // record, etc.) — drop it so it doesn't block the rest of the
        // queue forever, and surface it instead of failing silently.
        await removeMutation(m.seq);
        emit({ type: 'item-failed', mutation: m, message: err.message });
      }
    }
    if (cancelRequested) return;
    await fullResync();
    emit({ type: 'done' });
  } finally {
    draining = false;
  }
}

// Resolves a parked conflict the way §7.3 prescribes:
//  - 'mine': adopt the server's current `updated_at` as the new baseline
//    and re-arm the mutation — the next drain sends the local version over.
//  - 'server': drop the queued op and overwrite the local copy with the
//    server snapshot captured at conflict time.
export async function resolveNoteConflict(id, choice) {
  const rec = await NotesCache.getOne(id);
  const conflict = rec?._conflict;
  if (!conflict) return;
  if (choice === 'server') {
    const srv = conflict.server;
    const created = srv.created_at && srv.created_at !== '0001-01-01T00:00:00Z' ? srv.created_at : rec.created_at;
    await NotesCache.putOne({ ...srv, created_at: created ?? srv.created_at, _dirty: false, _deleted: false, _baselineUpdatedAt: srv.updated_at });
    await removeMutation(conflict.seq);
    return;
  }
  const { _conflict, ...rest } = rec;
  await NotesCache.putOne({ ...rest, _baselineUpdatedAt: conflict.server.updated_at, _dirty: true });
  await setMutationConflicted(conflict.seq, false);
  drainQueue();
}

async function fetchAllNotes() {
  const perPage = 200;
  let page = 1;
  let all = [];
  for (;;) {
    const res = await notesRemote.listNotes({ page, perPage });
    const items = res?.data?.items || [];
    all = all.concat(items);
    const total = res?.data?.total ?? all.length;
    if (items.length < perPage || all.length >= total) break;
    page += 1;
  }
  return all;
}

// §7.4: all pull-writes funnel through this single resync — concurrent
// callers (drain tail, warmCache, …) join the in-flight run instead of
// starting a parallel fetch+merge.
let resyncPromise = null;
function fullResync() {
  if (!resyncPromise) {
    resyncPromise = (async () => {
      try {
        const [notes, catsRes] = await Promise.all([fetchAllNotes(), categoriesRemote.listCategories()]);
        await NotesCache.mergeFromServer(notes);
        await CategoriesCache.mergeFromServer(catsRes?.data?.items || []);
      } catch (e) {
        // best-effort refresh — the queue itself is already empty at this point
      }
    })().finally(() => { resyncPromise = null; });
  }
  return resyncPromise;
}

// Called once on login / app mount while online, so offline search and
// browsing have the full dataset to work with, not just whatever page was
// last viewed. Skipped while a drain is running — its trailing resync
// covers the same ground.
export async function warmCache() {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
  if (draining) return;
  await fullResync();
  emit({ type: 'warmed' });
}
