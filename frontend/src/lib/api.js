const TOKEN_KEY_PREFIX = 'focusguard_token_';

export function getAuthToken(role) {
  return sessionStorage.getItem(`${TOKEN_KEY_PREFIX}${role}`) || '';
}

export function setAuthToken(role, token) {
  if (token) {
    sessionStorage.setItem(`${TOKEN_KEY_PREFIX}${role}`, token);
  } else {
    sessionStorage.removeItem(`${TOKEN_KEY_PREFIX}${role}`);
  }
}

export function clearAuthToken(role) {
  sessionStorage.removeItem(`${TOKEN_KEY_PREFIX}${role}`);
}

export async function apiRequest(path, { method = 'GET', body, role } = {}) {
  const headers = {};
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (role) {
    const token = getAuthToken(role);
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
  }

  const res = await fetch(path, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.message || data.error || `HTTP ${res.status}`);
    err.status = res.status;
    throw err;
  }
  return data;
}

export function getAuthenticatedSnapshotUrl(snapshotUrl) {
  if (!snapshotUrl) return '';
  const token = getAuthToken('admin');
  if (!token) return snapshotUrl;
  const separator = snapshotUrl.includes('?') ? '&' : '?';
  return `${snapshotUrl}${separator}token=${encodeURIComponent(token)}`;
}

export async function downloadAuthenticatedFile(path, filename, role = 'admin') {
  const token = getAuthToken(role);
  const res = await fetch(path, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!res.ok) {
    throw new Error('Không thể tải xuống tệp báo cáo!');
  }
  const blob = await res.blob();
  const url = window.URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.URL.revokeObjectURL(url);
}
