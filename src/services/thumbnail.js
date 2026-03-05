const path = require('path');
const fs = require('fs-extra');
const logger = require('./logger');

/**
 * Generate a thumbnail for an STL or 3MF file.
 * For 3MF files we try to extract the embedded thumbnail first.
 * For STL we use a placeholder with geometry info.
 */
async function generateThumbnail(filepath, outputPath) {
  const ext = path.extname(filepath).toLowerCase();

  try {
    if (ext === '.3mf') {
      const thumb = await extract3mfThumbnail(filepath, outputPath);
      if (thumb) return '/thumbnails/' + path.basename(outputPath);
    }

    // Fallback: generate a simple SVG-based thumbnail and convert
    await generatePlaceholderThumbnail(filepath, outputPath);
    return '/thumbnails/' + path.basename(outputPath);
  } catch (err) {
    logger.warn(`Thumbnail generation failed for ${filepath}: ${err.message}`);
    return null;
  }
}

async function extract3mfThumbnail(filepath, outputPath) {
  try {
    const AdmZip = require('adm-zip');
    const zip = new AdmZip(filepath);
    const entries = zip.getEntries();

    // 3MF thumbnail is typically at Thumbnails/thumbnail.png or .thumbnail.png
    for (const entry of entries) {
      const name = entry.entryName.toLowerCase();
      if ((name.includes('thumbnail') || name.includes('preview')) &&
          (name.endsWith('.png') || name.endsWith('.jpg'))) {
        const data = entry.getData();
        await fs.writeFile(outputPath, data);
        logger.debug(`Extracted 3MF thumbnail: ${entry.entryName}`);
        return true;
      }
    }
    return false;
  } catch (err) {
    return false;
  }
}

async function generatePlaceholderThumbnail(filepath, outputPath) {
  // Create a styled SVG thumbnail and save as PNG using sharp
  const sharp = require('sharp');
  const filename = path.basename(filepath);
  const ext = path.extname(filepath).toLowerCase().slice(1);

  const colors = {
    stl: { bg: '#1a1a2e', accent: '#e94560', text: '#ffffff' },
    '3mf': { bg: '#0f3460', accent: '#16213e', text: '#e94560' }
  };
  const c = colors[ext] || colors.stl;

  // Generate initials from filename
  const words = filename.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').split(' ');
  const initials = words.slice(0, 2).map(w => w[0] || '').join('').toUpperCase() || '3D';

  const svg = `
<svg width="256" height="256" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" style="stop-color:${c.bg}"/>
      <stop offset="100%" style="stop-color:${c.accent}"/>
    </linearGradient>
  </defs>
  <rect width="256" height="256" fill="url(#bg)" rx="12"/>
  <text x="128" y="130" font-family="monospace" font-size="64" font-weight="bold"
    text-anchor="middle" fill="${c.text}" opacity="0.9">${initials}</text>
  <text x="128" y="190" font-family="monospace" font-size="18" text-anchor="middle"
    fill="${c.text}" opacity="0.5">.${ext.toUpperCase()}</text>
  <rect x="20" y="210" width="216" height="2" fill="${c.text}" opacity="0.2" rx="1"/>
  <text x="128" y="238" font-family="monospace" font-size="11" text-anchor="middle"
    fill="${c.text}" opacity="0.4">${filename.slice(0, 28)}</text>
</svg>`;

  await sharp(Buffer.from(svg)).png().toFile(outputPath);
}

module.exports = { generateThumbnail };
