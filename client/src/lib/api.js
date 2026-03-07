const BASE = '';

function getDownloadBase() {
  if (typeof window === 'undefined') return BASE;
  if (BASE) return BASE;
  // CRA dev server runs on 3001 while backend runs on 3000.
  if (window.location.port === '3001') {
    return `${window.location.protocol}//${window.location.hostname}:3000`;
  }
  return '';
}

function getApiBase() {
  return getDownloadBase();
}

async function api(path, options = {}) {
  const res = await fetch(getApiBase() + '/api' + path, {
    headers: { 'Content-Type': 'application/json', ...options.headers },
    ...options,
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error(err.error || 'Request failed');
  }
  return res.json();
}

async function apiForm(path, formData) {
  const res = await fetch(getApiBase() + '/api' + path, {
    method: 'POST',
    body: formData,
  });

  const contentType = res.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) {
    const text = await res.text().catch(() => '');
    if (!res.ok) {
      throw new Error(`Upload failed (${res.status}). ${text.slice(0, 160) || 'Non-JSON server response'}`);
    }
    throw new Error('Server returned a non-JSON response');
  }

  const payload = await res.json();
  if (!res.ok) {
    throw new Error(payload.error || 'Request failed');
  }
  return payload;
}

export const modelsApi = {
  list: (params = {}) => api(`/models?${new URLSearchParams(params)}`),
  get: (id) => api(`/models/${id}`),

  upload: (files, folder = '') => {
    const form = new FormData();
    if (folder) form.append('folder', folder);
    files.forEach(f => form.append('files', f));
    return apiForm('/models/upload', form);
  },

  uploadZip: (file, groupName = '') => {
    const form = new FormData();
    form.append('file', file);
    if (groupName) form.append('groupName', groupName);
    return apiForm('/models/upload-zip', form);
  },

  uploadFolder: (files, relativePaths, groupName = '', groupMode = 'single') => {
    const form = new FormData();
    files.forEach(f => form.append('files', f));
    form.append('relativePaths', JSON.stringify(relativePaths));
    if (groupName) form.append('groupName', groupName);
    form.append('groupMode', groupMode);
    return apiForm('/models/upload-folder', form).catch(async (err) => {
      // Backward compatibility for servers that do not yet expose /upload-folder.
      if (!String(err.message || '').includes('404')) throw err;
      if (groupMode !== 'single') {
        throw new Error('Folder split mode needs backend restart (missing /upload-folder route)');
      }
      const fallback = new FormData();
      if (groupName) fallback.append('folder', groupName);
      files.forEach(f => fallback.append('files', f));
      return apiForm('/models/upload', fallback);
    });
  },

  uploadIncoming: (files, relativePaths = []) => {
    const form = new FormData();
    files.forEach(f => form.append('files', f));
    form.append('relativePaths', JSON.stringify(relativePaths));
    return apiForm('/models/upload-incoming', form);
  },

  incomingList: () => api('/models/incoming'),
  reindexFolder: (id) => api(`/models/${id}/reindex-folder`, { method: 'POST' }),
  setThumbnailFromImage: (id, fileId) => api(`/models/${id}/thumbnail-from-image`, {
    method: 'POST',
    body: JSON.stringify({ fileId }),
  }),

  uploadGcode: (id, file) => {
    const form = new FormData();
    form.append('file', file);
    return apiForm(`/models/${id}/upload-gcode`, form);
  },

  update: (id, data) => api(`/models/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
  rate: (id, rating) => api(`/models/${id}/rate`, { method: 'POST', body: JSON.stringify({ rating }) }),
  delete: (id, deleteFile = false) => api(`/models/${id}?deleteFile=${deleteFile}`, { method: 'DELETE' }),
  bulkAction: (action, modelIds, options = {}) => api('/models/bulk-action', {
    method: 'POST',
    body: JSON.stringify({ action, modelIds, options }),
  }),
  deleteFile: (id, fileId, deleteFile = false) => api(`/models/${id}/files/${fileId}?deleteFile=${deleteFile}`, { method: 'DELETE' }),
  setPrimary: (id, fileId) => api(`/models/${id}/files/${fileId}/primary`, { method: 'PATCH' }),
  processIncoming: () => api('/models/process-incoming', { method: 'POST' }),
  processPreview: (id) => api(`/models/${id}/process-preview`, { method: 'POST' }),
  savePreview: (id, data) => api(`/models/${id}/save-preview`, { method: 'POST', body: JSON.stringify(data) }),
  processPreviewsAll: () => api('/models/process-previews', { method: 'POST' }),
  openInSlicer: (id) => api(`/models/${id}/open-in-slicer`, { method: 'POST' }),
  folders: () => api('/models/folders'),
  downloadUrl: (id, fileId = null) => {
    const base = getDownloadBase();
    return fileId
      ? `${base}/api/models/${id}/download/${fileId}`
      : `${base}/api/models/${id}/download`;
  },
  imageUrl: (id, fileId) => {
    const base = getDownloadBase();
    return `${base}/api/models/${id}/files/${fileId}/image`;
  },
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
  diagnostics: () => api('/bambu/diagnostics'),
  files: () => api('/bambu/files'),
  localModels: () => api('/bambu/local-models'),
  print: (data) => api('/bambu/print', { method: 'POST', body: JSON.stringify(data) }),
  printRemote: (data) => api('/bambu/print-remote', { method: 'POST', body: JSON.stringify(data) }),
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

export const logsApi = {
  list: (params = {}) => api(`/logs?${new URLSearchParams(params)}`),
};

export const settingsApi = {
  get: () => api('/settings'),
  save: (data) => api('/settings', { method: 'PATCH', body: JSON.stringify(data) }),
  testPrinter: (type, config) => api('/settings/test-printer', { method: 'POST', body: JSON.stringify({ type, config }) }),
  testOpenScad: (binary = '') => api('/settings/test-openscad', { method: 'POST', body: JSON.stringify({ binary }) }),
};

export const scadApi = {
  list: () => api('/scad'),
  get: (id) => api(`/scad/${id}`),
  parameters: (id) => api(`/scad/${id}/parameters`),
  create: (name, code) => api('/scad', { method: 'POST', body: JSON.stringify({ name, code }) }),
  source: (id) => api(`/scad/${id}/source`),
  update: (id, data) => api(`/scad/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
  rate: (id, rating) => api(`/scad/${id}/rate`, { method: 'POST', body: JSON.stringify({ rating }) }),
  setTags: (id, tags) => api(`/scad/${id}/tags`, { method: 'PUT', body: JSON.stringify({ tags }) }),
  renderPreview: (id, parameters = {}) => api(`/scad/${id}/render-preview`, { method: 'POST', body: JSON.stringify({ parameters }) }),
  remove: (id, deleteFile = false) => api(`/scad/${id}?deleteFile=${deleteFile}`, { method: 'DELETE' }),
  saveToLibrary: (id, parameters = {}) => api(`/scad/${id}/save-to-library`, { method: 'POST', body: JSON.stringify({ parameters }) }),
  upload: (files, relativePaths = []) => {
    const form = new FormData();
    files.forEach(f => form.append('files', f));
    form.append('relativePaths', JSON.stringify(relativePaths));
    return apiForm('/scad/upload', form);
  },
};

export const assembliesApi = {
  list: () => api('/assemblies'),
  get: (id) => api(`/assemblies/${id}`),
  update: (id, data) => api(`/assemblies/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
  rate: (id, rating) => api(`/assemblies/${id}/rate`, { method: 'POST', body: JSON.stringify({ rating }) }),
  print: (id, data = {}) => api(`/assemblies/${id}/print`, { method: 'POST', body: JSON.stringify(data) }),
  uploadGcode: (id, file) => {
    const form = new FormData();
    form.append('file', file);
    return apiForm(`/assemblies/${id}/upload-gcode`, form);
  },
  remove: (id, deleteFile = false) => api(`/assemblies/${id}?deleteFile=${deleteFile}`, { method: 'DELETE' }),
  upload: (files, relativePaths = []) => {
    const form = new FormData();
    files.forEach(f => form.append('files', f));
    form.append('relativePaths', JSON.stringify(relativePaths));
    return apiForm('/assemblies/upload', form);
  },
};

export const filamentApi = {
  listSpools: () => api('/filament/spools'),
  createSpool: (data) => api('/filament/spools', { method: 'POST', body: JSON.stringify(data) }),
  updateSpool: (id, data) => api(`/filament/spools/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
  deleteSpool: (id) => api(`/filament/spools/${id}`, { method: 'DELETE' }),
  stores: () => api('/filament/stores'),
  brands: () => api('/filament/brands'),
  reprocessPrints: () => api('/filament/reprocess-prints', { method: 'POST' }),
};
