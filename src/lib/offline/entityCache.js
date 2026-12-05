// Shared cache logic for `notes` and `categories` — same shape, same
// write-through/dirty/tombstone rules, just different stores & search
// fields. See notesCache.js / categoriesCache.js for the instances.
import { tx, reqToPromise } from './db';

export function createEntityCache(storeName, { searchFields = [] } = {}) {
  async function listAll({ includeDeleted = false } = {}) {
    const all = await tx([storeName], 'readonly', (s) => reqToPromise(s[storeName].getAll())) || [];
    return includeDeleted ? all : all.filter((r) => !r._deleted);
  }

  async function getOne(id) {
    return tx([storeName], 'readonly', (s) => reqToPromise(s[storeName].get(id)));
  }

  async function putOne(record) {
    await tx([storeName], 'readwrite', (s) => reqToPromise(s[storeName].put(record)));
    return record;
  }

  async function removeOne(id) {
    return tx([storeName], 'readwrite', (s) => reqToPromise(s[storeName].delete(id)));
  }

  // Write-through from a successful network response. Never overwrites a
  // record that has an unsynced local change (`_dirty`), is queued for
  // deletion (`_deleted`) or is holding an unresolved sync conflict
  // (`_conflict`) — the mutation queue is the source of truth for those
  // until it drains / the user resolves. `_baselineUpdatedAt` pins the
  // server-side updated_at the local copy was last known to match — the
  // conflict check in syncManager compares it against the live value.
  async function mergeFromServer(records) {
    return tx([storeName], 'readwrite', async (s) => {
      for (const r of records) {
        const existing = await reqToPromise(s[storeName].get(r.id));
        if (existing && (existing._dirty || existing._deleted || existing._conflict)) continue;
        // §5.4: the backend zeroes `created_at` after any PUT — the local
        // cache stays the source of truth for it, so a zeroed/missing
        // server value never overwrites a real local one.
        const created = r.created_at && r.created_at !== '0001-01-01T00:00:00Z' ? r.created_at : existing?.created_at;
        await reqToPromise(s[storeName].put({ ...r, created_at: created ?? r.created_at, _baselineUpdatedAt: r.updated_at }));
      }
    });
  }

  async function search(q) {
    const needle = (q || '').trim().toLowerCase();
    const all = await listAll();
    if (!needle) return all;
    return all.filter((r) => searchFields.some((f) => String(r[f] || '').toLowerCase().includes(needle)));
  }

  return { listAll, getOne, putOne, removeOne, mergeFromServer, search };
}
