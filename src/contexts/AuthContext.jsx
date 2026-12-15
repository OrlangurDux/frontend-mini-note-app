import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/router';
import { AuthStorage } from '../lib/authStorage';
import { setUnauthorizedHandler, refreshSession } from '../lib/apiClient';
import * as authApi from '../lib/api/auth';
import * as profileApi from '../lib/api/profile';
import { drainQueue, cancelSync } from '../lib/offline/syncManager';
import { countMutations } from '../lib/offline/mutationQueue';
import { claimCache, releaseCache, labelCache, ownerKey } from '../lib/offline/cacheOwner';
import { STORAGE_KEYS } from '../config';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [user, setUser] = useState(null);
  const [ready, setReady] = useState(false);

  // Email typed at login, kept for the 2FA step (verifyOtp only gets a code).
  const pendingEmail = useRef('');
  // The account this tab is showing (localStorage is shared across tabs).
  const tabOwner = useRef('');

  // Ends the session.
  //  - Deliberate sign-out (default): removes the token AND all locally
  //    cached data of this account (notes, categories, queue, tags), so the
  //    next person using this browser starts clean. Whatever is still
  //    unsynced is lost — callers run syncBeforeSignOut() first and confirm
  //    with the user if anything is left.
  //  - `keepData` (the server rejected an expired token): only the token
  //    goes; the cache stays, marked with its owner, so queued edits survive
  //    for the same user's next sign-in. A different user signing in
  //    finds a foreign owner and the cache is wiped (see claimCache).
  // Step one of a deliberate sign-out: while the token is still valid, try
  // to push unsynced offline edits, then report how many are still waiting
  // (offline, server unreachable). The UI asks for confirmation if > 0.
  const syncBeforeSignOut = useCallback(async () => {
    try {
      const online = typeof navigator === 'undefined' || navigator.onLine !== false;
      if (online && AuthStorage.isValid() && (await countMutations()) > 0) {
        await Promise.race([drainQueue(), new Promise((r) => setTimeout(r, 8000))]);
      }
      return await countMutations();
    } catch (e) {
      return 0; // storage unavailable — nothing is queued that we could lose
    }
  }, []);

  // Best-effort server revocation for a deliberate sign-out (§6.24): the
  // refresh token dies on the backend so the session can't be prolonged.
  // /users/logout revokes both halves of the session server-side (access →
  // 401 code 2, refresh → code 89). Failures are still swallowed — offline
  // or a dead session means the local wipe proceeds either way. An expired
  // access token is refreshed first so the CURRENT (post-rotation) refresh
  // token is the one we revoke.
  const revokeRemote = useCallback(async () => {
    try {
      const online = typeof navigator === 'undefined' || navigator.onLine !== false;
      if (!online || !AuthStorage.getRefreshToken()) return;
      if (AuthStorage.getToken() && !AuthStorage.isValid()) await refreshSession();
      const rt = AuthStorage.getRefreshToken();
      if (!rt) return;
      await Promise.race([
        authApi.logoutRemote(rt).catch(() => {}),
        new Promise((r) => setTimeout(r, 3000)),
      ]);
    } catch (e) { /* offline or dead session — local wipe proceeds anyway */ }
  }, []);

  const logout = useCallback(async ({ keepData = false } = {}) => {
    if (!keepData) {
      await revokeRemote();
      try {
        await cancelSync();
        await releaseCache();
      } catch (e) { /* storage unavailable — nothing more to clear */ }
      AuthStorage.clearOwner();
      tabOwner.current = '';
    }
    AuthStorage.clear();
    setIsAuthenticated(false);
    setUser(null);
  }, [revokeRemote]);

  useEffect(() => {
    setUnauthorizedHandler(() => logout({ keepData: true }));
    // A token whose locally-recorded expiry has passed while the browser
    // is offline can't actually be verified right now — treat the session
    // as still-authenticated so the user keeps access to their cached
    // notes and queued edits. The next real request once back online will
    // get a genuine 401 (see setUnauthorizedHandler above) if the token
    // really is dead, and that's when we actually log out.
    const online = typeof navigator === 'undefined' ? true : navigator.onLine;
    const hasToken = !!AuthStorage.getToken();
    let authed = AuthStorage.isValid() || (hasToken && !online);
    let alive = true;
    (async () => {
      // Access tokens live ~15 min but the refresh is long-lived (§6.24):
      // an expired access token with a live refresh and a network is a
      // recoverable session, not a logout — renew it before deciding.
      if (!authed && hasToken && online && AuthStorage.getRefreshToken()) {
        authed = await refreshSession();
      }
      // Before anything reads the cache: make sure it belongs to this
      // session's account. A session from before owners were recorded has
      // an unknown owner, so its cache is dropped once (re-filled from the
      // server) rather than trusted.
      if (authed) {
        tabOwner.current = AuthStorage.getOwner();
        try { await claimCache(AuthStorage.getOwner()); } catch (e) { /* no IndexedDB */ }
      }
      if (!alive) return;
      setIsAuthenticated(authed);
      setReady(true);
    })();
    return () => { alive = false; };
  }, [logout]);

  // Another tab signed in as someone else: this tab's in-memory notes would
  // be the wrong account's, so start over from the stored session.
  useEffect(() => {
    const onStorage = (e) => {
      if (e.key === STORAGE_KEYS.authOwner && e.newValue && tabOwner.current && e.newValue !== tabOwner.current) {
        window.location.reload();
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  useEffect(() => {
    if (!isAuthenticated) return;
    profileApi.getProfile().then((res) => {
      const data = res?.data || null;
      setUser(data);
      // The profile is the authority on whose session this is: record it
      // (covers sessions from before owners were recorded, and a changed
      // email) without disturbing the already-reconciled cache.
      const owner = ownerKey(data?.email);
      if (owner && AuthStorage.getOwner() !== owner) {
        AuthStorage.setOwner(owner);
        tabOwner.current = owner;
        labelCache(owner).catch(() => {});
      }
    }).catch(() => {});
  }, [isAuthenticated]);

  // Shared by both the direct-login and post-2FA paths: only a real Bearer
  // response should ever be persisted as the session token.
  const completeLogin = useCallback(async (res, email) => {
    // A different account than the one whose data is cached here? Wipe it
    // BEFORE the token is stored and the queue drains — otherwise the
    // previous user's pending edits would be sent under this user's token.
    const owner = ownerKey(email);
    await claimCache(owner);
    AuthStorage.set(res.access_token, res.expires_in, res.refresh_token);
    AuthStorage.setOwner(owner);
    tabOwner.current = owner;
    setIsAuthenticated(true);
    // Push anything that piled up offline under a previous (possibly
    // since-expired) session of the SAME user right away, rather than
    // waiting for the next online/offline browser event to trigger a drain.
    drainQueue();
    return res;
  }, []);

  // When the account has 2FA enabled, /users/login responds with
  // token_type "mfa" and a short-lived (~60s) token instead of a session —
  // that token is NOT a bearer credential, it's only good for one call to
  // /users/otp alongside the current TOTP code. Never store it as the auth
  // token: the caller (LoginScreen) checks `token_type` on the result and
  // routes to the code-entry step instead of treating this as signed in.
  const login = useCallback(async (email, password) => {
    const res = await authApi.login(email, password);
    pendingEmail.current = email;
    if (res.token_type === 'mfa') return res;
    return completeLogin(res, email);
  }, [completeLogin]);

  const verifyOtp = useCallback(async (mfaToken, code) => {
    const res = await authApi.verifyOtp(mfaToken, code);
    return completeLogin(res, pendingEmail.current);
  }, [completeLogin]);

  const register = useCallback(async (email, password) => {
    return authApi.register(email, password);
  }, []);

  return (
    <AuthContext.Provider value={{ isAuthenticated, user, ready, login, verifyOtp, register, logout, syncBeforeSignOut, setUser }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}

// Pages call this to gate access; redirects to /login once hydration is
// done and there's no valid session.
export function useRequireAuth() {
  const { isAuthenticated, ready } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (ready && !isAuthenticated) router.replace('/login');
  }, [ready, isAuthenticated, router]);

  return { ready, isAuthenticated };
}
