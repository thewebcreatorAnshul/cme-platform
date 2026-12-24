export type Role =
  | 'ADMIN'
  | 'FOUNDER'
  | 'CO_FOUNDER'
  | 'INTERN_HEAD'
  | 'HR'
  | 'CORE_TEAM'
  | 'INTERN';
export type User = {
  id: string;
  name: string;
  username: string;
  email: string;
  role: Role;
  active: boolean;
};
export type Entity = { _id: string; [key: string]: any };
const base = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');
export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
let refreshPromise: Promise<boolean> | null = null;
let unauthorizedHandler: (() => void) | null = null;
export function setUnauthorizedHandler(fn: (() => void) | null) {
  unauthorizedHandler = fn;
}
async function refresh() {
  if (!refreshPromise)
    refreshPromise = (async () => {
      const rotate = async () => {
        // Another tab may have refreshed the shared cookies while this tab waited.
        const current = await fetch(base + '/api/auth/me', { credentials: 'include' });
        if (current.ok) return true;
        const response = await fetch(base + '/api/auth/refresh', {
          method: 'POST',
          credentials: 'include',
          headers: { 'X-CME-Request': '1' },
        });
        return response.ok;
      };
      return typeof navigator !== 'undefined' && navigator.locks
        ? navigator.locks.request('cme-session-refresh', rotate)
        : rotate();
    })()
      .catch(() => false)
      .finally(() => {
        refreshPromise = null;
      });
  return refreshPromise;
}
export async function api<T = any>(
  path: string,
  method = 'GET',
  body?: unknown,
  retry = true,
): Promise<T> {
  const r = await fetch(base + '/api' + path, {
    method,
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', 'X-CME-Request': '1' },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  if (r.status === 401 && retry && !path.startsWith('/auth/') && (await refresh()))
    return api(path, method, body, false);
  if (r.status === 401 && !path.startsWith('/auth/')) unauthorizedHandler?.();
  const payload = await r
    .json()
    .catch(() => ({ error: { message: 'The API returned an invalid response' } }));
  if (!r.ok) throw new ApiError(r.status, payload.error?.message || 'Request failed');
  return payload.data as T;
}
export async function getMe(): Promise<User | null> {
  try {
    return await api<User>('/auth/me', 'GET', undefined, false);
  } catch (e) {
    if (e instanceof ApiError && e.status === 401 && (await refresh())) {
      try {
        return await api<User>('/auth/me', 'GET', undefined, false);
      } catch {
        return null;
      }
    }
    return null;
  }
}
export const roleLabel = (r: string) =>
  r === 'INTERN_HEAD'
    ? 'Interns Head'
    : r === 'CO_FOUNDER'
      ? 'Co-Founder'
      : r
          .toLowerCase()
          .replaceAll('_', ' ')
          .replace(/\b\w/g, (c) => c.toUpperCase());
export const greetingName = (user?: User | null) => {
  if (!user) return '';
  const trimmed = (user.name ?? '').trim();
  if (user.role === 'FOUNDER') {
    const looksInternal =
      !trimmed ||
      trimmed.toLowerCase() === (user.username ?? '').trim().toLowerCase() ||
      /^cme[_\-\s]?interns?$/i.test(trimmed) ||
      (!trimmed.includes(' ') && trimmed.includes('_'));
    if (looksInternal) return 'Founder';
  }
  return trimmed ? trimmed.split(/\s+/)[0] : roleLabel(user.role);
};
export const can = (
  role: Role,
  key:
    | 'users'
    | 'cohorts'
    | 'tasks'
    | 'review'
    | 'points'
    | 'attendance'
    | 'announcements'
    | 'audit',
  cohortManage = true,
) => {
  const allowed = {
    users: ['ADMIN', 'FOUNDER', 'INTERN_HEAD'],
    cohorts: ['ADMIN', 'FOUNDER'],
    tasks: ['ADMIN', 'FOUNDER', 'CO_FOUNDER', 'INTERN_HEAD', 'CORE_TEAM'],
    review: ['ADMIN', 'FOUNDER', 'CO_FOUNDER', 'INTERN_HEAD', 'HR', 'CORE_TEAM'],
    points: ['ADMIN', 'FOUNDER', 'INTERN_HEAD'],
    attendance: ['ADMIN', 'FOUNDER'],
    announcements: ['ADMIN', 'FOUNDER', 'CO_FOUNDER', 'INTERN_HEAD', 'CORE_TEAM'],
    audit: ['ADMIN', 'FOUNDER', 'CO_FOUNDER', 'INTERN_HEAD', 'HR', 'CORE_TEAM'],
  }[key].includes(role);
  if (!allowed) return false;
  if (role === 'CORE_TEAM' && ['tasks', 'review', 'announcements', 'audit'].includes(key))
    return cohortManage;
  return true;
};
export async function uploadFile(file: File): Promise<string> {
  const format = file.name.split('.').pop()?.toLowerCase();
  if (!format || !['pdf', 'png', 'jpg', 'jpeg'].includes(format) || file.size > 10 * 1024 * 1024)
    throw new Error('Use a PDF, PNG or JPEG up to 10 MB.');
  const signed = await api<any>('/assets/sign', 'POST', { bytes: file.size, format });
  const form = new FormData();
  form.append('file', file);
  for (const [key, value] of Object.entries({
    ...signed.params,
    api_key: signed.apiKey,
    signature: signed.signature,
  }))
    form.append(key, String(value));
  const response = await fetch(`https://api.cloudinary.com/v1_1/${signed.cloudName}/image/upload`, {
    method: 'POST',
    body: form,
  });
  if (!response.ok) throw new Error('Cloudinary upload failed.');
  return (await api<{ assetId: string }>('/assets/complete', 'POST', { assetId: signed.assetId }))
    .assetId;
}
