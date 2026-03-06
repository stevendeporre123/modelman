const path = require('path');
const AdmZip = require('adm-zip');

function isGcode3mfName(filename) {
  return /\.gcode\.3mf$/i.test(String(filename || ''));
}

function parseNumber(value) {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  const match = String(value).match(/-?\d+(?:[.,]\d+)?/);
  if (!match) return null;
  return Number.parseFloat(match[0].replace(',', '.'));
}

function parseDurationSeconds(raw) {
  if (!raw) return null;
  const text = String(raw).trim().toLowerCase();
  if (!text) return null;

  if (/^\d{1,2}:\d{2}(:\d{2})?$/.test(text)) {
    const parts = text.split(':').map((x) => Number.parseInt(x, 10) || 0);
    if (parts.length === 2) return parts[0] * 60 + parts[1];
    return parts[0] * 3600 + parts[1] * 60 + parts[2];
  }

  let total = 0;
  const d = text.match(/(\d+(?:[.,]\d+)?)\s*d/);
  const h = text.match(/(\d+(?:[.,]\d+)?)\s*h/);
  const m = text.match(/(\d+(?:[.,]\d+)?)\s*m(?![a-z])/);
  const s = text.match(/(\d+(?:[.,]\d+)?)\s*s/);

  if (d) total += (parseNumber(d[1]) || 0) * 86400;
  if (h) total += (parseNumber(h[1]) || 0) * 3600;
  if (m) total += (parseNumber(m[1]) || 0) * 60;
  if (s) total += parseNumber(s[1]) || 0;
  if (total > 0) return Math.round(total);

  const numeric = parseNumber(text);
  if (numeric === null) return null;
  return numeric > 1000 ? Math.round(numeric) : null;
}

function parseFilamentTypes(raw) {
  if (!raw) return [];
  const text = String(raw).replace(/[;\[\]]/g, ' ').trim();
  if (!text) return [];
  const out = new Set();
  text
    .split(/[,/|]+/)
    .map((v) => v.trim())
    .filter(Boolean)
    .forEach((v) => out.add(v.toUpperCase()));
  return [...out];
}

function fromGcodeComments(content) {
  const max = Math.min(content.length, 2 * 1024 * 1024);
  const text = content.toString('utf8', 0, max);
  const lines = text.split(/\r?\n/);

  let printTimeText = null;
  let printTimeSeconds = null;
  let filamentWeightGrams = null;
  let filamentUsedMm = null;
  const filamentTypes = new Set();

  for (const line of lines) {
    if (printTimeSeconds === null) {
      const m = line.match(/estimated printing time[^:=]*[:=]\s*(.+)$/i) || line.match(/print(?:ing)? time[^:=]*[:=]\s*(.+)$/i);
      if (m) {
        printTimeText = m[1].trim();
        printTimeSeconds = parseDurationSeconds(printTimeText);
      }
    }
    if (filamentWeightGrams === null) {
      const m = line.match(/(?:total\s+)?filament(?:\s+used)?\s*\[g\][^:=]*[:=]\s*([0-9.,]+)/i);
      if (m) filamentWeightGrams = parseNumber(m[1]);
    }
    if (filamentUsedMm === null) {
      const m = line.match(/filament(?:\s+used)?\s*\[mm\][^:=]*[:=]\s*([0-9.,]+)/i);
      if (m) filamentUsedMm = parseNumber(m[1]);
    }
    const t = line.match(/filament(?:_| )type[^:=]*[:=]\s*(.+)$/i);
    if (t) {
      parseFilamentTypes(t[1]).forEach((x) => filamentTypes.add(x));
    }
  }

  return {
    printTimeText,
    printTimeSeconds,
    filamentWeightGrams,
    filamentUsedMm,
    filamentTypes: [...filamentTypes],
  };
}

function fromJsonTree(value, acc) {
  if (value === null || value === undefined) return;
  if (Array.isArray(value)) {
    value.forEach((item) => fromJsonTree(item, acc));
    return;
  }
  if (typeof value !== 'object') return;

  for (const [key, raw] of Object.entries(value)) {
    const k = key.toLowerCase();
    if (raw && typeof raw === 'object') {
      fromJsonTree(raw, acc);
      continue;
    }
    if (typeof raw === 'string' || typeof raw === 'number') {
      if (acc.printTimeSeconds === null && /(print|estimate|total).*(time|duration)|time.*(print|duration)/.test(k)) {
        const seconds = parseDurationSeconds(raw);
        if (seconds !== null) acc.printTimeSeconds = seconds;
        if (!acc.printTimeText && typeof raw === 'string') acc.printTimeText = raw.trim();
      }
      if (acc.filamentWeightGrams === null && /filament.*(weight|gram|g$)|weight.*filament|used_weight/.test(k)) {
        const n = parseNumber(raw);
        if (n !== null) acc.filamentWeightGrams = n;
      }
      if (acc.filamentUsedMm === null && /filament.*(length|mm|used)|used.*filament/.test(k)) {
        const n = parseNumber(raw);
        if (n !== null) acc.filamentUsedMm = n;
      }
      if (/filament.*type|material/.test(k)) {
        parseFilamentTypes(raw).forEach((t) => acc.filamentTypes.add(t));
      }
    }
  }
}

function normalizeResult(raw) {
  const out = {
    printTimeSeconds: raw.printTimeSeconds ?? null,
    printTimeText: raw.printTimeText || null,
    filamentWeightGrams: raw.filamentWeightGrams ?? null,
    filamentUsedMm: raw.filamentUsedMm ?? null,
    filamentTypes: [...new Set(raw.filamentTypes || [])],
  };
  return out;
}

async function extractGcode3mfInfo(filePath) {
  const filename = path.basename(filePath || '');
  if (!isGcode3mfName(filename)) {
    return { isGcode3mf: false, info: null };
  }

  try {
    const zip = new AdmZip(filePath);
    const entries = zip.getEntries().filter((e) => !e.isDirectory);
    const gcodeEntry = entries.find((e) => /metadata\/plate_\d+\.gcode$/i.test(e.entryName))
      || entries.find((e) => /\.gcode$/i.test(e.entryName));

    const jsonEntries = entries.filter((e) => /\.json$/i.test(e.entryName));
    const fromJson = {
      printTimeSeconds: null,
      printTimeText: null,
      filamentWeightGrams: null,
      filamentUsedMm: null,
      filamentTypes: new Set(),
    };

    for (const entry of jsonEntries) {
      try {
        const payload = JSON.parse(entry.getData().toString('utf8'));
        fromJsonTree(payload, fromJson);
      } catch {
        // Ignore malformed JSON members inside archives.
      }
    }

    const fromComments = gcodeEntry ? fromGcodeComments(gcodeEntry.getData()) : {};
    const combined = normalizeResult({
      printTimeSeconds: fromJson.printTimeSeconds ?? fromComments.printTimeSeconds ?? null,
      printTimeText: fromJson.printTimeText || fromComments.printTimeText || null,
      filamentWeightGrams: fromJson.filamentWeightGrams ?? fromComments.filamentWeightGrams ?? null,
      filamentUsedMm: fromJson.filamentUsedMm ?? fromComments.filamentUsedMm ?? null,
      filamentTypes: [...fromJson.filamentTypes, ...(fromComments.filamentTypes || [])],
    });

    const hasInfo = combined.printTimeSeconds !== null
      || combined.printTimeText
      || combined.filamentWeightGrams !== null
      || combined.filamentUsedMm !== null
      || combined.filamentTypes.length > 0;

    return { isGcode3mf: true, info: hasInfo ? combined : null };
  } catch {
    return { isGcode3mf: true, info: null };
  }
}

module.exports = {
  isGcode3mfName,
  extractGcode3mfInfo,
};
