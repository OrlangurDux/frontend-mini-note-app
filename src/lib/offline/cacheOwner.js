// The offline cache (IndexedDB: notes, categories, unsynced mutation queue)
// and the local-only tags belong to exactly one account. Without this, two
// people signing in from the same browser would end up with each other's
// notes in the cache — and the previous user's queued edits would be
// replayed under the new user's token.
//
// Owner = backend + email, since the same email on a different backend
// (see the domain switcher) is a different account.
import { STORAGE_KEYS } from '../../config';
import { removeItem } from '../safeStorage';
import { Domains } from '../domains';
import { tx, reqToPromise, clearAllStores, setWritesBlocked } from './db';
import { clearNoteFilter } from '../noteFilter';

export function ownerKey(email) {
  const e = String(email || '').trim().toLowerCase();
  if (!e) return '';
  let base = '';
  try { base = Domains.getActive().baseUrl.replace(/\/+$/, ''); } catch (err) { /* no active domain */ }
  return base + '|' + e;
}

async function readOwner() {
  const rec = await tx(['meta'], 'readonly', (s) => reqToPromise(s.meta.get('owner')));
  return rec ? rec.value : '';
}

// Everything user-specific kept in this browser: the IndexedDB stores,
// the per-note tags in localStorage, and the persisted notes filter —
// §6.18: its category ids point into the wiped cache.
export async function wipeLocalData() {
  removeItem(STORAGE_KEYS.noteTags);
  clearNoteFilter();
  await clearAllStores();
}

// One caller at a time (React Strict Mode runs effects twice).
let chain = Promise.resolve();

// Makes the cache belong to `owner`: if it holds anything for someone else
// — or for nobody known, as with caches created before owners were
// recorded — it is emptied first. Also lifts the sign-out write block.
export function claimCache(owner) {
  const run = async () => {
    setWritesBlocked(false);
    if (!owner) { await wipeLocalData(); return true; }
    const current = await readOwner();
    const wiped = current !== owner;
    if (wiped) await wipeLocalData();
    await tx(['meta'], 'readwrite', (s) => reqToPromise(s.meta.put({ key: 'owner', value: owner })));
    return wiped;
  };
  chain = chain.then(run, run);
  return chain;
}

// Re-labels the cache without touching its content — for when the profile
// reports the account's canonical email after the session was already
// reconciled with the cache.
export async function labelCache(owner) {
  if (!owner) return;
  await tx(['meta'], 'readwrite', (s) => reqToPromise(s.meta.put({ key: 'owner', value: owner })));
}

// Deliberate sign-out: stop further cache writes, then empty everything.
export async function releaseCache() {
  setWritesBlocked(true);
  await wipeLocalData();
}
