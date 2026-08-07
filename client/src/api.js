export const API_BASE = String(import.meta.env.VITE_API_URL || '').replace(/\/$/, '');

export function assetUrl(value) {
  if (!value) return '';
  if (/^https?:\/\//i.test(value) || value.startsWith('data:') || value.startsWith('blob:')) return value;
  // Asset frontend seperti /qris-placeholder.svg tetap berasal dari domain Vercel.
  if (value.startsWith('/')) return value;
  return value;
}

export function getToken() {
  return localStorage.getItem('ironhub_token');
}

export function setSession(token, user, refreshToken = null) {
  localStorage.setItem('ironhub_token', token);
  localStorage.setItem('ironhub_user', JSON.stringify(user));
  if (refreshToken) localStorage.setItem('ironhub_refresh_token', refreshToken);
}

export function clearSession() {
  localStorage.removeItem('ironhub_token');
  localStorage.removeItem('ironhub_refresh_token');
  localStorage.removeItem('ironhub_user');
}

let refreshPromise = null;

async function refreshAccessToken() {
  const refreshToken = localStorage.getItem('ironhub_refresh_token');
  if (!refreshToken) return null;
  if (!refreshPromise) {
    refreshPromise = fetch(`${API_BASE}/api/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken })
    }).then(async (response) => {
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.token) throw new Error(data.message || 'Sesi sudah berakhir.');
      localStorage.setItem('ironhub_token', data.token);
      if (data.refreshToken) localStorage.setItem('ironhub_refresh_token', data.refreshToken);
      return data.token;
    }).catch(() => {
      clearSession();
      return null;
    }).finally(() => { refreshPromise = null; });
  }
  return refreshPromise;
}

export async function api(path, options = {}, retry = true) {
  if (!API_BASE) {
    const error = new Error('VITE_API_URL belum diatur. Isi client/.env untuk development atau Environment Variables di Vercel.');
    error.status = 500;
    throw error;
  }

  const token = getToken();
  const headers = new Headers(options.headers || {});
  if (token) headers.set('Authorization', `Bearer ${token}`);
  if (!(options.body instanceof FormData) && options.body !== undefined) {
    headers.set('Content-Type', 'application/json');
  }

  let response = await fetch(`${API_BASE}${path}`, { ...options, headers });

  if (response.status === 401 && retry && !path.startsWith('/api/auth/')) {
    const freshToken = await refreshAccessToken();
    if (freshToken) {
      headers.set('Authorization', `Bearer ${freshToken}`);
      response = await fetch(`${API_BASE}${path}`, { ...options, headers });
    }
  }

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data.message || 'Permintaan gagal.');
    error.status = response.status;
    error.data = data;
    throw error;
  }
  return data;
}

export const formatMoney = (value) => new Intl.NumberFormat('id-ID', {
  style: 'currency', currency: 'IDR', maximumFractionDigits: 0
}).format(Number(value || 0));

export const formatDate = (value, withTime = false) => {
  if (!value) return '-';
  return new Intl.DateTimeFormat('id-ID', withTime
    ? { dateStyle: 'medium', timeStyle: 'short' }
    : { day: '2-digit', month: 'short', year: 'numeric' }
  ).format(new Date(value));
};
