const path = require('path');
const { execFile } = require('child_process');
const { promisify } = require('util');

const execFileAsync = promisify(execFile);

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

async function testOpenScad(preferredBin = '') {
  const resolved = await resolveOpenScadBin(preferredBin);
  return { success: true, ...resolved };
}

function unique(arr) {
  return [...new Set(arr.filter(Boolean).map(v => String(v).trim()).filter(Boolean))];
}

module.exports = { resolveOpenScadBin, testOpenScad };
