import { STORAGE_KEYS } from '../config';
import { getItem, removeItem, setItem } from './safeStorage';

export const AuthStorage = {
  getToken() {
    return getItem(STORAGE_KEYS.authToken, '');
  },
  getExpiresAt() {
    const v = getItem(STORAGE_KEYS.authExpiresAt, '');
    return v ? Number(v) : 0;
  },
  set(token, expiresIn, refreshToken) {
    setItem(STORAGE_KEYS.authToken, token);
    const n = Number(expiresIn) || 0;
    // The API's `expires_in` is actually an absolute unix timestamp (in
    // seconds) — it matches the JWT's own `exp` claim, not a duration.
    // Guard with a duration fallback in case that ever changes upstream.
    const expiresAt = n > 1e6 ? n * 1000 : Date.now() + Math.max(0, n) * 1000;
    setItem(STORAGE_KEYS.authExpiresAt, String(expiresAt));
    if (refreshToken !== undefined) setItem(STORAGE_KEYS.authRefresh, refreshToken);
  },
  getRefreshToken() {
    return getItem(STORAGE_KEYS.authRefresh, '');
  },
  setRefreshToken(refreshToken) {
    setItem(STORAGE_KEYS.authRefresh, refreshToken);
  },
  // The token goes on any sign-out; the owner marker stays after a forced
  // one (expired session) so the same user signing back in keeps their
  // unsynced offline edits — see clearOwner() for a deliberate sign-out.
  clear() {
    removeItem(STORAGE_KEYS.authToken);
    removeItem(STORAGE_KEYS.authExpiresAt);
    removeItem(STORAGE_KEYS.authRefresh);
  },
  getOwner() {
    return getItem(STORAGE_KEYS.authOwner, '');
  },
  setOwner(owner) {
    setItem(STORAGE_KEYS.authOwner, owner);
  },
  clearOwner() {
    removeItem(STORAGE_KEYS.authOwner);
  },
  isValid() {
    const token = AuthStorage.getToken();
    if (!token) return false;
    const expiresAt = AuthStorage.getExpiresAt();
    return !expiresAt || Date.now() < expiresAt;
  },
};
