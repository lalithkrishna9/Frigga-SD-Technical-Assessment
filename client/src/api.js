// An explicit VITE_API_URL always wins, so split client/API deployments work in production too.
export const API = import.meta.env.VITE_API_URL
  || (import.meta.env.PROD ? '/api' : 'http://localhost:4000/api');

let unauthorizedHandler = null;

// Called when an authenticated request comes back 401 (e.g. the session expired mid-use).
export function setUnauthorizedHandler(handler) {
  unauthorizedHandler = handler;
}

export class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

/**
 * options.skipUnauthorized: a 401 here is an expected answer (login, session probe),
 * so it must not trigger the global "session expired" handling.
 */
export async function call(path, options = {}) {
  const { skipUnauthorized, headers, ...fetchOptions } = options;
  const response = await fetch(`${API}${path}`, {
    credentials: 'include',
    ...fetchOptions,
    headers: { ...(fetchOptions.body ? { 'Content-Type': 'application/json' } : {}), ...headers },
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (response.status === 401 && !skipUnauthorized) unauthorizedHandler?.();
    const detail = Array.isArray(data.details) && data.details[0]?.message ? `: ${data.details[0].message}` : '';
    throw new ApiError(`${data.error || 'Request failed'}${detail}`, response.status);
  }
  return data;
}

export const json = (body) => JSON.stringify(body);
