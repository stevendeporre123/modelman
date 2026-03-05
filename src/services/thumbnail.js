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

async function generateStlPreviews(filepath, { thumbSize = 320, previewSize = 1280, force = false } = {}) {
  const ext = path.extname(filepath).toLowerCase();
  if (ext !== '.stl') return { thumbnail: null, preview: null };

  const dir = path.dirname(filepath);
  const base = path.basename(filepath, ext);
  const thumbPath = path.join(dir, `${base}.thumb.png`);
  const previewPath = path.join(dir, `${base}.preview.png`);

  try {
    if (force || !await fs.pathExists(thumbPath)) {
      const thumbPng = await renderStlToPng(filepath, thumbSize);
      await fs.writeFile(thumbPath, thumbPng);
    }
    if (force || !await fs.pathExists(previewPath)) {
      const previewPng = await renderStlToPng(filepath, previewSize);
      await fs.writeFile(previewPath, previewPng);
    }

    return {
      thumbnail: toFilesUrl(thumbPath),
      preview: toFilesUrl(previewPath),
    };
  } catch (err) {
    logger.warn(`STL preview generation failed for ${filepath}: ${err.message}`);
    return { thumbnail: null, preview: null };
  }
}

async function renderStlToPng(filepath, size) {
  const sharp = require('sharp');
  const { parseHTML } = require('linkedom');
  const THREE = await import('three');
  const { STLLoader } = await import('three/examples/jsm/loaders/STLLoader.js');
  const { SVGRenderer } = await import('three/examples/jsm/renderers/SVGRenderer.js');

  const { window } = parseHTML('<html><body></body></html>');
  const previousWindow = global.window;
  const previousDocument = global.document;
  const previousSelf = global.self;
  global.window = window;
  global.document = window.document;
  global.self = window;

  try {
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 1000);
    camera.position.set(2, 2, 2);
    camera.lookAt(0, 0, 0);

    const loader = new STLLoader();
    const fileBuffer = await fs.readFile(filepath);
    const arrayBuffer = fileBuffer.buffer.slice(fileBuffer.byteOffset, fileBuffer.byteOffset + fileBuffer.byteLength);
    const geometry = loader.parse(arrayBuffer);
    geometry.computeVertexNormals();
    // STL files are typically Z-up; rotate into Three.js Y-up for a natural "on bed" pose.
    geometry.rotateX(-Math.PI / 2);
    normalizeGeometryForPreview(geometry, THREE);

    const mesh = new THREE.Mesh(
      geometry,
      new THREE.MeshPhongMaterial({
        color: 0xd9dde6,
        shininess: 35,
        specular: 0x3f4657,
      })
    );

    const { maxDim, minY } = centerAndMeasure(mesh, THREE);
    scene.add(mesh);

    // Marketplace-style lighting with a softer key light.
    const keyLight = new THREE.DirectionalLight(0xffffff, 1.0);
    keyLight.position.set(4.2, 5.8, 3.8);
    scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight(0xd7e6ff, 0.45);
    fillLight.position.set(-3.5, 2.2, 2.0);
    scene.add(fillLight);

    const hemi = new THREE.HemisphereLight(0xffffff, 0xc7d3ea, 0.55);
    scene.add(hemi);

    // Default auto previews use a transparent bed (no visible build plate).
    const bedY = minY - Math.max(0.03, maxDim * 0.04);
    mesh.position.y -= bedY;

    const renderer = new SVGRenderer();
    renderer.setSize(size, size);
    renderer.render(scene, camera);

    const svg = renderer.domElement.outerHTML;
    const modelPng = await sharp(Buffer.from(svg)).png().toBuffer();

    // Subtle gradient background for a cleaner card look.
    const bgSvg = `
<svg width="${size}" height="${size}" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <linearGradient id="g" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#f9fbff"/>
      <stop offset="100%" stop-color="#dbe5f3"/>
    </linearGradient>
    <radialGradient id="v" cx="50%" cy="20%" r="85%">
      <stop offset="65%" stop-color="#ffffff" stop-opacity="0"/>
      <stop offset="100%" stop-color="#8fa0bd" stop-opacity="0.16"/>
    </radialGradient>
  </defs>
  <rect width="${size}" height="${size}" fill="url(#g)"/>
  <rect width="${size}" height="${size}" fill="url(#v)"/>
</svg>`;

    const squaredModel = await sharp(modelPng)
      .resize(size, size, {
        fit: 'contain',
        background: { r: 0, g: 0, b: 0, alpha: 0 },
      })
      .png()
      .toBuffer();

    return sharp(Buffer.from(bgSvg))
      .resize(size, size, { fit: 'fill' })
      .composite([{ input: squaredModel }])
      .png()
      .toBuffer();
  } finally {
    global.window = previousWindow;
    global.document = previousDocument;
    global.self = previousSelf;
  }
}

function centerAndMeasure(object, THREE) {
  const box = new THREE.Box3().setFromObject(object);
  const center = box.getCenter(new THREE.Vector3());
  const size = box.getSize(new THREE.Vector3());

  object.position.sub(center);
  return {
    size,
    maxDim: Math.max(size.x, size.y, size.z) || 1,
    minY: -size.y / 2,
  };
}

function normalizeGeometryForPreview(geometry, THREE) {
  const pos = geometry?.attributes?.position;
  if (!pos || !pos.count) return;

  let cx = 0, cy = 0, cz = 0, valid = 0;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) continue;
    cx += x; cy += y; cz += z; valid += 1;
  }
  if (!valid) return;

  cx /= valid; cy /= valid; cz /= valid;

  const distances = [];
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) continue;
    const dx = x - cx, dy = y - cy, dz = z - cz;
    distances.push(Math.sqrt(dx * dx + dy * dy + dz * dz));
  }
  if (!distances.length) return;

  distances.sort((a, b) => a - b);
  const p98 = distances[Math.min(distances.length - 1, Math.floor(distances.length * 0.98))];
  const fallback = distances[distances.length - 1];
  const radius = (Number.isFinite(p98) && p98 > 0) ? p98 : fallback;
  if (!radius || !Number.isFinite(radius)) return;

  // Normalize to a stable display envelope while ignoring extreme outlier vertices.
  const targetRadius = 0.9;
  const s = targetRadius / radius;
  geometry.translate(-cx, -cy, -cz);
  geometry.scale(s, s, s);
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  geometry.computeVertexNormals();
}

function toFilesUrl(absPath) {
  const modelsDir = path.resolve(process.env.MODELS_DIR || '/data/models');
  const rel = path.relative(modelsDir, path.resolve(absPath)).replace(/\\/g, '/');
  return `/files/${encodeURI(rel)}`;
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

module.exports = { generateThumbnail, generateStlPreviews };
