// OpenSCAD binary resolution and rendering utilities.
const path = require('path');
const { execFile } = require('child_process');
const { promisify } = require('util');

const execFileAsync = promisify(execFile);

/**
 * Converts a JS value to an OpenSCAD literal string for use with -D.
 * @param {*} value
 * @returns {string}
 */
function scadLiteral(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  return JSON.stringify(String(value ?? ''));
}

async function resolveOpenScadBin(preferredBin = '') {
  const candidates = [];
  if (preferredBin) candidates.push(preferredBin);
  if (process.env.OPENSCAD_BIN) candidates.push(process.env.OPENSCAD_BIN);
  candidates.push('openscad');

  if (process.platform === 'win32') {
    const programFiles = process.env['ProgramFiles'] || 'C:\\Program Files';
    const programFilesX86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
    candidates.push(
      path.join(programFiles, 'OpenSCAD', 'openscad.com'),
      path.join(programFiles, 'OpenSCAD', 'openscad.exe'),
      path.join(programFilesX86, 'OpenSCAD', 'openscad.com'),
      path.join(programFilesX86, 'OpenSCAD', 'openscad.exe')
    );
  } else if (process.platform === 'darwin') {
    candidates.push('/Applications/OpenSCAD.app/Contents/MacOS/OpenSCAD');
  } else {
    candidates.push('/usr/bin/openscad', '/usr/local/bin/openscad');
  }

  for (const cmd of unique(candidates)) {
    try {
      const out = await execFileAsync(cmd, ['--version'], { windowsHide: true, timeout: 8000 });
      const text = `${out?.stdout || ''} ${out?.stderr || ''}`.trim();
      return { binary: cmd, version: text || 'OpenSCAD detected' };
    } catch {
      // try next
    }
  }

  const hint = process.platform === 'win32'
    ? 'Example: C:\\Program Files\\OpenSCAD\\openscad.com'
    : 'Example: /usr/bin/openscad';
  throw new Error(`OpenSCAD binary not found. Configure OPENSCAD_BIN or settings.tools.openscadBin. ${hint}`);
}

/**
 * Renders a SCAD file to a PNG thumbnail using OpenSCAD's preview renderer.
 * Falls back to --render if --preview is not available (older OpenSCAD builds).
 * @param {string} scadPath - Absolute path to the .scad source file.
 * @param {string} outputPng - Absolute path for the output .png file.
 * @param {Object} paramValues - Key/value map of parameter overrides (e.g. { width: 20 }).
 * @param {string} preferredBin - Optional path to the OpenSCAD binary.
 * @returns {Promise<void>}
 */
async function renderPreview(scadPath, outputPng, paramValues = {}, preferredBin = '') {
  const { binary } = await resolveOpenScadBin(preferredBin);
  const defArgs = Object.entries(paramValues)
    .flatMap(([k, v]) => ['-D', `${k}=${scadLiteral(v)}`]);
  // --render forces a full CGAL render (slower but works on all versions).
  // --imgsize, --autocenter, --viewall are supported since OpenSCAD 2015.03.
  // We intentionally avoid --preview (not universally available) and --colorscheme
  // (optional, skip to maximise compatibility).
  try {
    await execFileAsync(binary, [
      '--render',
      '--imgsize=512,512',
      '--autocenter',
      '--viewall',
      '-o', outputPng,
      ...defArgs,
      scadPath,
    ], { windowsHide: true, timeout: 120000 });
  } catch (err) {
    // Attach OpenSCAD's own stderr to the thrown error for easier debugging
    const detail = (err.stderr || err.stdout || '').trim();
    throw new Error(`OpenSCAD render failed: ${err.message}${detail ? `\n${detail}` : ''}`);
  }
}

async function testOpenScad(preferredBin = '') {
  const resolved = await resolveOpenScadBin(preferredBin);
  return { success: true, ...resolved };
}

function unique(arr) {
  return [...new Set(arr.filter(Boolean).map(v => String(v).trim()).filter(Boolean))];
}

/**
 * Resolves the Bambu Studio binary path, checking known installation locations.
 * @param {string} preferredBin - Optional explicit path from settings.
 * @returns {Promise<string>} Resolved binary path.
 */
async function resolveBambuStudioBin(preferredBin = '') {
  const fs = require('fs');
  const candidates = [];
  if (preferredBin) candidates.push(preferredBin);
  if (process.env.BAMBU_STUDIO_BIN) candidates.push(process.env.BAMBU_STUDIO_BIN);

  if (process.platform === 'win32') {
    const pf  = process.env['ProgramFiles']      || 'C:\\Program Files';
    const pf86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
    candidates.push(
      path.join(pf,   'Bambu Studio', 'bambu-studio.exe'),
      path.join(pf,   'BambuStudio',  'bambu-studio.exe'),
      path.join(pf,   'BambuStudio',  'BambuStudio.exe'),
      path.join(pf86, 'Bambu Studio', 'bambu-studio.exe'),
    );
  } else if (process.platform === 'darwin') {
    candidates.push('/Applications/BambuStudio.app/Contents/MacOS/BambuStudio');
  } else {
    candidates.push('bambu-studio', '/usr/bin/bambu-studio', '/usr/local/bin/bambu-studio');
  }

  for (const cmd of unique(candidates)) {
    if (path.isAbsolute(cmd)) {
      if (fs.existsSync(cmd)) return cmd;
    } else {
      // Non-absolute — probe via PATH
      try {
        await execFileAsync(cmd, ['--version'], { windowsHide: true, timeout: 5000 });
        return cmd;
      } catch { /* try next */ }
    }
  }

  throw new Error(
    'Bambu Studio not found. Set the path in Settings → Tools → Bambu Studio binary.'
  );
}

module.exports = { resolveOpenScadBin, testOpenScad, renderPreview, resolveBambuStudioBin };
