// Fetch wrapper for the Mini Note RESTful API.
// - Base URL is resolved from the active domain on every call (so switching
//   domains in the UI affects the very next request, no reload needed).
// - Most endpoints take `formData` (x-www-form-urlencoded or multipart),
//   only a couple of unused/secondary ones use JSON bodies.
// - Responses follow UniversalDTO: { success, status, data, error }.
import { Domains } from './domains';
import { AuthStorage } from './authStorage';
import { ENDPOINTS } from '../config';

export class ApiError extends Error {
  constructor(message, { status, code } = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

let unauthorizedHandler = null;
// Fires the handler once per dead-session streak instead of once per failed
// request — a burst of parallel calls shouldn't re-run the logout flow.
let unauthorizedNotified = false;
export function setUnauthorizedHandler(fn) {
  unauthorizedHandler = fn;
}

let refreshPromise = null;

async function doRefresh(refreshToken) {
  if (!refreshToken) return false;
  try {
    const base = Domains.getActive().baseUrl.replace(/\/+$/, '');
    const res = await fetch(base + ENDPOINTS.refresh.path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ refresh_token: refreshToken }),
    });
    const payload = await res.json().catch(() => null);
    if (!res.ok || !payload?.access_token) return false;
    // The backend rotates the pair on every refresh (§5.12) — persist the
    // NEW refresh token together with the access JWT; the old one is dead.
    AuthStorage.set(payload.access_token, payload.expires_in, payload.refresh_token);
    return true;
  } catch (e) {
    return false;
  }
}

// Exchanges the stored refresh token for a fresh access+refresh pair
// (§6.24). Single-flight: a burst of requests hitting an expired access
// token or a 401 all join the same in-flight exchange instead of each
// firing /users/refresh — a second call with an already-rotated token
// would get code 89 and force an undeserved logout.
export function refreshSession() {
  if (refreshPromise) return refreshPromise;
  const usedRt = AuthStorage.getRefreshToken();
  if (!usedRt) return Promise.resolve(false);
  refreshPromise = doRefresh(usedRt).then((ok) => {
    // Cross-tab rotation (tabs share localStorage): if our call failed but
    // the stored token changed while we waited, another tab already
    // rotated successfully — retry once with the value it left behind.
    if (!ok) {
      const currentRt = AuthStorage.getRefreshToken();
      if (currentRt && currentRt !== usedRt) return doRefresh(currentRt);
    }
    return ok;
  }).finally(() => { refreshPromise = null; });
  return refreshPromise;
}

function buildUrl(path, pathParams, query) {
  const base = Domains.getActive().baseUrl.replace(/\/+$/, '');
  let resolved = path;
  Object.entries(pathParams || {}).forEach(([key, value]) => {
    resolved = resolved.replace('{' + key + '}', encodeURIComponent(value));
  });
  const qs = new URLSearchParams();
  Object.entries(query || {}).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== '') qs.set(key, value);
  });
  const queryString = qs.toString();
  return base + resolved + (queryString ? '?' + queryString : '');
}

function buildBody(form, asMultipart) {
  if (!form) return undefined;
  if (asMultipart) {
    const fd = new FormData();
    Object.entries(form).forEach(([key, value]) => {
      if (value !== undefined && value !== null) fd.append(key, value);
    });
    return fd;
  }
  const usp = new URLSearchParams();
  Object.entries(form).forEach(([key, value]) => {
    if (value !== undefined && value !== null) usp.set(key, value);
  });
  return usp;
}

export async function apiRequest({
  method,
  path,
  pathParams,
  query,
  form,
  json,
  multipart = false,
  auth = true,
  _retried = false,
}) {
  // Access tokens live ~15 minutes (§5.12). If ours is locally known to be
  // expired, refresh first instead of burning a guaranteed-401 roundtrip.
  if (auth && !_retried && AuthStorage.getToken() && !AuthStorage.isValid()) {
    await refreshSession();
  }

  const url = buildUrl(path, pathParams, query);
  const headers = {};
  if (auth) {
    const token = AuthStorage.getToken();
    if (token) headers.Authorization = 'Bearer ' + token;
  }

  let body;
  if (json !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(json);
  } else if (form !== undefined) {
    body = buildBody(form, multipart);
    // multipart body sets its own Content-Type (with boundary); the
    // URLSearchParams case lets fetch default to text/plain, so set it.
    if (!multipart) headers['Content-Type'] = 'application/x-www-form-urlencoded';
  }

  let res;
  try {
    res = await fetch(url, { method, headers, body });
  } catch (e) {
    throw new ApiError('Network error: could not reach ' + url, { status: 0 });
  }

  let payload = null;
  try {
    payload = await res.json();
  } catch (e) {
    payload = null;
  }

  // Auth-dead signals (§6.24): protected routes answer 401 for a missing or
  // invalid access token; a 400 with code 63 ("Invalid token") or code 80
  // (user document gone — e.g. the account was deleted elsewhere) means the
  // same. Either way the session gets one refresh-and-retry cycle.
  const authDead = res.status === 401 ||
    (res.status === 400 && (payload?.error?.code === 63 || payload?.error?.code === 80));
  if (authDead) {
    if (auth && !_retried && (await refreshSession())) {
      return apiRequest({ method, path, pathParams, query, form, json, multipart, auth, _retried: true });
    }
    if (!unauthorizedNotified) {
      unauthorizedNotified = true;
      if (unauthorizedHandler) unauthorizedHandler();
    }
    throw new ApiError(payload?.error?.message || 'Unauthorized', {
      status: res.status === 401 ? 401 : res.status,
      code: payload?.error?.code,
    });
  }

  if (!res.ok || (payload && payload.success === false)) {
    const message = payload?.error?.message || res.statusText || 'Request failed';
    throw new ApiError(message, { status: res.status, code: payload?.error?.code });
  }

  unauthorizedNotified = false;
  return payload;
}
