import { useEffect, useMemo, useRef, useState } from 'react';
import { X, Save, Loader2, RotateCcw } from 'lucide-react';
import { modelsApi } from '../lib/api';

export default function PreviewStudioModal({ open, model, initialFileId, onClose, onSaved }) {
  const mountRef = useRef(null);
  const rendererRef = useRef(null);
  const sceneRef = useRef(null);
  const cameraRef = useRef(null);
  const controlsRef = useRef(null);
  const objectRef = useRef(null);
  const groundRef = useRef(null);
  const rafRef = useRef(null);
  const threeRef = useRef(null);

  const [selectedFileId, setSelectedFileId] = useState(initialFileId || '');
  const [loadingModel, setLoadingModel] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [viewerReady, setViewerReady] = useState(false);
  const [zRotation, setZRotation] = useState(0);
  const [bedTheme, setBedTheme] = useState('clean');
  const [modelColor, setModelColor] = useState('#d9dde6');

  const printableFiles = useMemo(
    () => (model?.files || []).filter((f) => f.filetype === 'stl' || f.filetype === '3mf'),
    [model]
  );

  useEffect(() => {
    if (!open) return;
    const first = initialFileId || printableFiles[0]?.id || '';
    setSelectedFileId(first);
    setZRotation(0);
    setBedTheme('clean');
    setModelColor('#d9dde6');
    setError('');
    setViewerReady(false);
  }, [open, initialFileId, printableFiles]);

  useEffect(() => {
    if (!open) return;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = '';
    };
  }, [open]);

  useEffect(() => {
    if (!open || !mountRef.current) return;
    let disposed = false;
    let removeResize = () => {};

    (async () => {
      const THREE = await import('three');
      const { OrbitControls } = await import('three/examples/jsm/controls/OrbitControls.js');
      threeRef.current = THREE;
      if (disposed) return;

      const scene = new THREE.Scene();
      sceneRef.current = scene;

      const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 2000);
      camera.position.set(2, 2, 2);
      camera.lookAt(0, 0, 0);
      cameraRef.current = camera;

      const renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        preserveDrawingBuffer: true,
      });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      rendererRef.current = renderer;
      mountRef.current.appendChild(renderer.domElement);

      const controls = new OrbitControls(camera, renderer.domElement);
      controls.enableDamping = true;
      controls.dampingFactor = 0.08;
      controls.target.set(0, 0, 0);
      controlsRef.current = controls;

      const keyLight = new THREE.DirectionalLight(0xffffff, 1.0);
      keyLight.position.set(4.2, 5.8, 3.8);
      scene.add(keyLight);

      const fillLight = new THREE.DirectionalLight(0xd7e6ff, 0.45);
      fillLight.position.set(-3.5, 2.2, 2.0);
      scene.add(fillLight);

      const hemi = new THREE.HemisphereLight(0xffffff, 0xc7d3ea, 0.55);
      scene.add(hemi);

      const ground = createPrintBed(THREE, bedTheme);
      ground.rotation.x = -Math.PI / 2;
      ground.position.y = -1;
      scene.add(ground);
      groundRef.current = ground;

      const makeGradientBg = () => {
        const c = document.createElement('canvas');
        c.width = 1024;
        c.height = 1024;
        const ctx = c.getContext('2d');
        const g = ctx.createLinearGradient(0, 0, c.width, c.height);
        g.addColorStop(0, '#f9fbff');
        g.addColorStop(1, '#dbe5f3');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, c.width, c.height);
        const r = ctx.createRadialGradient(c.width / 2, c.height * 0.2, 10, c.width / 2, c.height * 0.2, c.width * 0.8);
        r.addColorStop(0, 'rgba(255,255,255,0)');
        r.addColorStop(1, 'rgba(143,160,189,0.16)');
        ctx.fillStyle = r;
        ctx.fillRect(0, 0, c.width, c.height);
        const tex = new THREE.CanvasTexture(c);
        tex.colorSpace = THREE.SRGBColorSpace;
        return tex;
      };
      scene.background = makeGradientBg();

      const resize = () => {
        const w = mountRef.current?.clientWidth || 1;
        const h = mountRef.current?.clientHeight || 1;
        const square = Math.max(1, Math.floor(Math.min(w, h)));
        camera.aspect = 1;
        camera.updateProjectionMatrix();
        renderer.setSize(square, square, false);
        renderer.domElement.style.position = 'absolute';
        renderer.domElement.style.left = `${Math.floor((w - square) / 2)}px`;
        renderer.domElement.style.top = `${Math.floor((h - square) / 2)}px`;
      };
      resize();
      window.addEventListener('resize', resize);
      removeResize = () => window.removeEventListener('resize', resize);

      const animate = () => {
        if (disposed) return;
        controls.update();
        renderer.render(scene, camera);
        rafRef.current = requestAnimationFrame(animate);
      };
      animate();
      setViewerReady(true);
    })().catch((e) => setError(e.message || 'Failed to initialize 3D preview'));

    return () => {
      disposed = true;
      removeResize();
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      if (controlsRef.current) controlsRef.current.dispose();
      if (rendererRef.current?.domElement?.parentNode) {
        rendererRef.current.domElement.parentNode.removeChild(rendererRef.current.domElement);
      }
      rendererRef.current?.dispose?.();
      rendererRef.current = null;
      sceneRef.current = null;
      cameraRef.current = null;
      controlsRef.current = null;
      objectRef.current = null;
      groundRef.current = null;
      setViewerReady(false);
    };
  }, [open]);

  useEffect(() => {
    const THREE = threeRef.current;
    const ground = groundRef.current;
    if (!THREE || !ground) return;
    const newGround = createPrintBed(THREE, bedTheme);
    const oldMat = ground.material;
    ground.material = newGround.material;
    oldMat?.map?.dispose?.();
    oldMat?.dispose?.();
  }, [bedTheme]);

  useEffect(() => {
    if (!open || !viewerReady || !selectedFileId || !rendererRef.current || !sceneRef.current || !cameraRef.current || !threeRef.current) return;

    let cancelled = false;
    setLoadingModel(true);
    setError('');

    (async () => {
      const THREE = threeRef.current;
      const selected = printableFiles.find((f) => f.id === selectedFileId);
      if (!selected) throw new Error('Selected file not found');

      const url = modelsApi.downloadUrl(model.id, selected.id);
      const res = await fetch(url);
      if (!res.ok) throw new Error(`Failed to load file (${res.status})`);
      const buffer = await res.arrayBuffer();

      const scene = sceneRef.current;
      if (objectRef.current) {
        scene.remove(objectRef.current);
        objectRef.current.traverse?.((child) => {
          child.geometry?.dispose?.();
          child.material?.dispose?.();
        });
        objectRef.current = null;
      }

      let object3d = null;
      if (selected.filetype === 'stl') {
        const { STLLoader } = await import('three/examples/jsm/loaders/STLLoader.js');
        const geometry = new STLLoader().parse(buffer);
        geometry.computeVertexNormals();
        object3d = new THREE.Mesh(
          geometry,
          new THREE.MeshPhongMaterial({
            color: 0xd9dde6,
            shininess: 35,
            specular: 0x3f4657,
          })
        );
      } else {
        const { ThreeMFLoader } = await import('three/examples/jsm/loaders/3MFLoader.js');
        object3d = new ThreeMFLoader().parse(buffer);
        object3d.traverse((c) => {
          if (c.isMesh && !c.material) c.material = new THREE.MeshStandardMaterial({ color: 0xd9dde6 });
        });
      }

      fitObjectInView(object3d, cameraRef.current, controlsRef.current, groundRef.current, THREE);
      if (!cancelled) {
        scene.add(object3d);
        objectRef.current = object3d;
        applyZRotation(object3d, 0);
        applyModelColor(object3d, modelColor);
      }
    })()
      .catch((e) => {
        if (!cancelled) setError(e.message || 'Failed to load model');
      })
      .finally(() => {
        if (!cancelled) setLoadingModel(false);
      });

    return () => {
      cancelled = true;
    };
  }, [open, viewerReady, selectedFileId, printableFiles, model?.id]);

  useEffect(() => {
    if (!objectRef.current) return;
    applyZRotation(objectRef.current, zRotation);
  }, [zRotation]);

  useEffect(() => {
    if (!objectRef.current) return;
    applyModelColor(objectRef.current, modelColor);
  }, [modelColor]);

  const resetCamera = () => {
    const THREE = threeRef.current;
    if (!THREE || !objectRef.current || !cameraRef.current || !controlsRef.current) return;
    fitObjectInView(objectRef.current, cameraRef.current, controlsRef.current, groundRef.current, THREE);
    setZRotation(0);
  };

  const handleSavePreview = async () => {
    if (!rendererRef.current || !selectedFileId) return;
    setSaving(true);
    setError('');
    try {
      const imageData = rendererRef.current.domElement.toDataURL('image/png');
      await modelsApi.savePreview(model.id, {
        fileId: selectedFileId,
        imageData,
        applyToModel: true,
      });
      onSaved && onSaved();
      onClose && onClose();
    } catch (e) {
      setError(e.message || 'Failed to save preview');
    } finally {
      setSaving(false);
    }
  };

  if (!open) return null;

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(0,0,0,0.72)',
        zIndex: 1200,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 24,
      }}
      onClick={onClose}
    >
      <div
        className="card"
        style={{ width: 'min(1100px, 96vw)', height: 'min(760px, 92vh)', padding: 14, display: 'grid', gridTemplateRows: 'auto 1fr auto', gap: 10 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <div style={{ fontFamily: 'var(--font-mono)', fontSize: 14, fontWeight: 700, flex: 1 }}>Preview Studio</div>
          <select value={selectedFileId} onChange={(e) => setSelectedFileId(e.target.value)} style={{ minWidth: 280 }}>
            {printableFiles.map((f) => (
              <option key={f.id} value={f.id}>{f.filename}</option>
            ))}
          </select>
          <select value={bedTheme} onChange={(e) => setBedTheme(e.target.value)} style={{ minWidth: 170 }}>
            <option value="clean">Bed: Clean Light</option>
            <option value="bambu">Bed: Bambu Style</option>
            <option value="dark">Bed: Dark Grid</option>
            <option value="transparent">Bed: Transparent</option>
          </select>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, color: 'var(--muted)' }}>
            Color
            <input
              type="color"
              value={modelColor}
              onChange={(e) => setModelColor(e.target.value)}
              style={{ width: 36, height: 28, padding: 0, border: '1px solid var(--border)', borderRadius: 6, background: 'transparent' }}
            />
          </label>
          <button className="btn btn-ghost btn-sm" onClick={resetCamera}>
            <RotateCcw size={13} /> Reset View
          </button>
          <button className="btn btn-ghost btn-sm" onClick={onClose}>
            <X size={14} />
          </button>
        </div>

        <div style={{ position: 'relative', borderRadius: 10, overflow: 'hidden', border: '1px solid var(--border)', minHeight: 420 }}>
          <div ref={mountRef} style={{ width: '100%', height: '100%' }} />
          {(loadingModel || saving) && (
            <div style={{ position: 'absolute', inset: 0, background: 'rgba(8,10,18,0.4)', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10 }}>
              <Loader2 size={18} className="spin" />
              <span style={{ fontSize: 12, fontFamily: 'var(--font-mono)' }}>
                {saving ? 'Preview opslaan...' : 'Model laden...'}
              </span>
            </div>
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <button className="btn btn-ghost btn-sm" onClick={() => setZRotation((v) => clampDeg(v - 15))}>Z -15°</button>
            <input
              type="range"
              min="-180"
              max="180"
              step="1"
              value={zRotation}
              onChange={(e) => setZRotation(Number(e.target.value))}
              style={{ width: 200 }}
            />
            <button className="btn btn-ghost btn-sm" onClick={() => setZRotation((v) => clampDeg(v + 15))}>Z +15°</button>
            <span style={{ fontSize: 12, color: 'var(--muted)', fontFamily: 'var(--font-mono)' }}>{zRotation}°</span>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button className="btn btn-ghost" onClick={onClose}>Cancel</button>
            <button className="btn btn-primary" onClick={handleSavePreview} disabled={saving || loadingModel || !selectedFileId}>
              <Save size={14} /> Save As Preview
            </button>
          </div>
        </div>

        <div style={{ marginTop: -6, fontSize: 12, color: error ? '#ff8e9b' : 'var(--muted)' }}>
          {error || 'Roteren: links slepen. Pan: rechts slepen. Zoom: muiswiel. Z-rotatie via slider of knoppen.'}
        </div>
      </div>
    </div>
  );
}

function fitObjectInView(object3d, camera, controls, ground, THREE) {
  const box = new THREE.Box3().setFromObject(object3d);
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  object3d.position.sub(center);

  const maxDim = Math.max(size.x, size.y, size.z) || 1;
  const halfFov = THREE.MathUtils.degToRad(camera.fov / 2);
  const distance = (maxDim / 2) / Math.tan(halfFov) * 1.45;
  const dir = new THREE.Vector3(1, 1, 1).normalize();
  camera.position.copy(dir.multiplyScalar(distance));
  camera.near = Math.max(0.01, distance / 100);
  camera.far = Math.max(1000, distance * 20);
  camera.lookAt(0, 0, 0);
  camera.updateProjectionMatrix();

  controls.target.set(0, 0, 0);
  controls.update();

  if (ground) {
    ground.scale.set(Math.max(2, maxDim * 2), Math.max(2, maxDim * 2), 1);
    ground.position.y = -size.y / 2 - Math.max(0.03, maxDim * 0.04);
  }
}

function applyZRotation(object3d, degrees) {
  object3d.rotation.z = (degrees * Math.PI) / 180;
}

function clampDeg(v) {
  if (v > 180) return 180;
  if (v < -180) return -180;
  return v;
}

function applyModelColor(object3d, hex) {
  object3d.traverse((c) => {
    if (!c.isMesh || !c.material) return;
    const mats = Array.isArray(c.material) ? c.material : [c.material];
    for (const m of mats) {
      if (!m?.color) continue;
      m.color.set(hex);
      m.needsUpdate = true;
    }
  });
}

function createPrintBed(THREE, theme = 'clean') {
  if (theme === 'transparent') {
    return new THREE.Mesh(
      new THREE.PlaneGeometry(6, 6),
      new THREE.MeshBasicMaterial({ transparent: true, opacity: 0 })
    );
  }

  const size = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  const themes = {
    clean: {
      bg0: '#f4f7fc', bg1: '#dde6f4',
      minor: 'rgba(70, 90, 120, 0.16)', major: 'rgba(48, 66, 96, 0.28)',
      border: 'rgba(42, 58, 84, 0.45)', center: 'rgba(35, 52, 76, 0.42)'
    },
    bambu: {
      bg0: '#1f232a', bg1: '#101319',
      minor: 'rgba(219, 230, 245, 0.10)', major: 'rgba(219, 230, 245, 0.18)',
      border: 'rgba(0, 212, 170, 0.42)', center: 'rgba(0, 212, 170, 0.36)'
    },
    dark: {
      bg0: '#171a22', bg1: '#0c0f15',
      minor: 'rgba(126, 146, 178, 0.12)', major: 'rgba(126, 146, 178, 0.22)',
      border: 'rgba(142, 165, 202, 0.40)', center: 'rgba(142, 165, 202, 0.34)'
    }
  };
  const t = themes[theme] || themes.clean;

  const bg = ctx.createLinearGradient(0, 0, size, size);
  bg.addColorStop(0, t.bg0);
  bg.addColorStop(1, t.bg1);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, size, size);

  // Fine grid.
  ctx.strokeStyle = t.minor;
  ctx.lineWidth = 1;
  for (let i = 0; i <= size; i += 32) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, size);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(size, i);
    ctx.stroke();
  }

  // Major grid.
  ctx.strokeStyle = t.major;
  ctx.lineWidth = 2;
  for (let i = 0; i <= size; i += 128) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, size);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(size, i);
    ctx.stroke();
  }

  // Build area border.
  ctx.strokeStyle = t.border;
  ctx.lineWidth = 4;
  ctx.strokeRect(18, 18, size - 36, size - 36);

  // Center cross.
  ctx.strokeStyle = t.center;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(size / 2, 0);
  ctx.lineTo(size / 2, size);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(0, size / 2);
  ctx.lineTo(size, size / 2);
  ctx.stroke();

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;

  const bed = new THREE.Mesh(
    new THREE.PlaneGeometry(6, 6),
    new THREE.MeshStandardMaterial({
      map: texture,
      roughness: 0.9,
      metalness: 0.02,
      color: 0xffffff,
    })
  );
  return bed;
}
