const BASE = '';

async function api(path, options = {}) {
  const res = await fetch(BASE + '/api' + path, {
    headers: { 'Content-Type': 'application/json', ...options.headers },
    ...options
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error(err.error || 'Request failed');
  }
  return res.json();
}

export const modelsApi = {
  list: (params = {}) => {
    const q = new URLSearchParams(params).toString();
    return api(`/models?${q}`);
  },
  get: (id) => api(`/models/${id}`),
  upload: (files, folder = '') => {
    const form = new FormData();
    files.forEach(f => form.append('files', f));
    if (folder) form.append('folder', folder);
    return fetch('/api/models/upload', { method: 'POST', body: form }).then(r => r.json());
  },
  update: (id, data) => api(`/models/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
  rate: (id, rating) => api(`/models/${id}/rate`, { method: 'POST', body: JSON.stringify({ rating }) }),
  delete: (id, deleteFile = false) => api(`/models/${id}?deleteFile=${deleteFile}`, { method: 'DELETE' }),
  folders: () => api('/models/folders'),
  downloadUrl: (id) => `/api/models/${id}/download`,
};

export const tagsApi = {
  list: () => api('/tags'),
  set: (modelId, tags) => api(`/tags/${modelId}`, { method: 'PUT', body: JSON.stringify({ tags }) }),
  autotag: (modelId) => api(`/tags/${modelId}/autotag`, { method: 'POST' }),
};

export const searchApi = {
  query: (q, params = {}) => api(`/search?q=${encodeURIComponent(q)}&${new URLSearchParams(params)}`),
};

export const bambuApi = {
  status: () => api('/bambu/status'),
  print: (data) => api('/bambu/print', { method: 'POST', body: JSON.stringify(data) }),
  pause: () => api('/bambu/pause', { method: 'POST' }),
  resume: () => api('/bambu/resume', { method: 'POST' }),
  stop: () => api('/bambu/stop', { method: 'POST' }),
};

export const cleanupApi = {
  preview: (dirs) => api('/cleanup/preview', { method: 'POST', body: JSON.stringify({ dirs }) }),
  run: (dirs) => api('/cleanup/run', { method: 'POST', body: JSON.stringify({ dirs }) }),
  log: () => api('/cleanup/log'),
};

export const statsApi = {
  get: () => api('/stats'),
};
