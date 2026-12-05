// §6.18: the notes-list filter is a combinable, persisted device setting —
// three independent dimensions (status / category incl. nested / starred)
// ANDed together, serialized as `status:<apiValue>+category:<id>+starred`
// in a fixed order, missing dimensions omitted, `all`/empty = reset.
// Search text is deliberately not persisted.
//
// Screens don't share state directly: writers (toolbar, Categories tab)
// go through writeNoteFilter, the list subscribes via FILTER_EVENT and
// re-reads — the same mechanism that restores the filter at app start.
import { Prefs } from './prefs';
import { removeItem } from './safeStorage';
import { STORAGE_KEYS } from '../config';

export const FILTER_EVENT = 'mininote:noteFilter';
const PREF_KEY = 'notesFilter';

export function serializeNoteFilter({ status, categoryId, starred } = {}) {
  const parts = [];
  if (status && status !== 'all') parts.push(`status:${status}`);
  if (categoryId) parts.push(`category:${categoryId}`);
  if (starred) parts.push('starred');
  return parts.length ? parts.join('+') : 'all';
}

export function parseNoteFilter(str) {
  const f = { status: 'all', categoryId: '', starred: false };
  if (!str || str === 'all') return f;
  for (const part of str.split('+')) {
    if (part === 'starred') f.starred = true;
    else if (part.startsWith('status:')) f.status = part.slice(7) || 'all';
    else if (part.startsWith('category:')) f.categoryId = part.slice(9);
  }
  return f;
}

export function readNoteFilter() {
  return parseNoteFilter(Prefs.get(PREF_KEY, 'all'));
}

export function writeNoteFilter(filter) {
  Prefs.set(PREF_KEY, serializeNoteFilter(filter));
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(FILTER_EVENT));
}

// Sign-out / account deletion reset the filter (§6.18 integrity) — called
// from wipeLocalData, which bypasses the Prefs consent gate on purpose:
// this is removal, not storage.
export function clearNoteFilter() {
  removeItem(STORAGE_KEYS.pref(PREF_KEY));
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(FILTER_EVENT));
}
