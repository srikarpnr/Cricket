import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

// A cricket ball under floodlights: polished leather, a raised seam with stitch rows that stream
// past as it backspins, floodlight dust and a pool of light on the grass. Purely decorative.
function buildBall() {
  const ball = new THREE.Group();
  const spin = new THREE.Group();
  ball.add(spin);

  const leather = new THREE.MeshPhysicalMaterial({
    color: 0x7d0a14, roughness: 0.45, clearcoat: 0.8, clearcoatRoughness: 0.25, sheen: 0.2, sheenColor: 0xff5a52,
  });
  spin.add(new THREE.Mesh(new THREE.SphereGeometry(1, 96, 96), leather));
  spin.add(new THREE.Mesh(new THREE.TorusGeometry(1, 0.03, 16, 180), new THREE.MeshStandardMaterial({ color: 0x7c0c15, roughness: 0.55 })));

  // Rows of stitching run parallel to the seam, so the backspin shows as stitches flowing along it.
  const rows = [-0.075, -0.045, 0.045, 0.075];
  const perRow = 150;
  const stitches = new THREE.InstancedMesh(
    new THREE.BoxGeometry(0.011, 0.03, 0.011),
    new THREE.MeshStandardMaterial({ color: 0xf2ede2, roughness: 0.6 }),
    rows.length * perRow,
  );
  const matrix = new THREE.Matrix4();
  const position = new THREE.Vector3();
  const rotation = new THREE.Quaternion();
  const scale = new THREE.Vector3(1, 1, 1);
  let index = 0;
  for (const z of rows) {
    const radius = Math.sqrt(1 - z * z) * 1.006;
    for (let k = 0; k < perRow; k += 1) {
      const angle = (k / perRow) * Math.PI * 2;
      position.set(Math.cos(angle) * radius, Math.sin(angle) * radius, z);
      rotation.setFromEuler(new THREE.Euler(0, 0, angle + (z > 0 ? 0.28 : -0.28)));
      stitches.setMatrixAt(index, matrix.compose(position, rotation, scale));
      index += 1;
    }
  }
  spin.add(stitches);
  return { ball, spin };
}

function buildDust(count) {
  const positions = new Float32Array(count * 3);
  const speeds = new Float32Array(count);
  for (let i = 0; i < count; i += 1) {
    positions[i * 3] = (Math.random() - 0.5) * 16;
    positions[i * 3 + 1] = (Math.random() - 0.5) * 9;
    positions[i * 3 + 2] = -Math.random() * 8 + 2;
    speeds[i] = 0.002 + Math.random() * 0.006;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const dust = new THREE.Points(geometry, new THREE.PointsMaterial({
    color: 0xfff1cf, size: 0.035, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending,
  }));
  return { dust, speeds };
}

function buildLightPool() {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  const gradient = ctx.createRadialGradient(128, 128, 0, 128, 128, 128);
  gradient.addColorStop(0, 'rgba(120, 200, 150, 0.55)');
  gradient.addColorStop(0.5, 'rgba(40, 120, 80, 0.18)');
  gradient.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 256, 256);
  const pool = new THREE.Mesh(
    new THREE.PlaneGeometry(7, 7),
    new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(canvas), transparent: true, depthWrite: false }),
  );
  pool.rotation.x = -Math.PI / 2;
  pool.position.y = -1.9;
  return pool;
}

export default function Hero3D() {
  const mount = useRef(null);

  useEffect(() => {
    const el = mount.current;
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let renderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
    } catch (err) {
      // No WebGL: the CSS floodlight gradient behind the hero stays as the backdrop.
      console.warn('3D hero unavailable:', err.message);
      return undefined;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.95;
    renderer.domElement.setAttribute('aria-hidden', 'true');
    el.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(renderer);
    const environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = environment;
    scene.environmentIntensity = 0.55;

    const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 100);
    const target = new THREE.Vector3();
    scene.add(new THREE.HemisphereLight(0xbcd7ff, 0x0b231d, 0.5));
    const key = new THREE.DirectionalLight(0xfff0d2, 2.4);
    key.position.set(-4, 6, 5);
    const rim = new THREE.DirectionalLight(0x7fb0ff, 2.2);
    rim.position.set(5, 2, -4);
    const warm = new THREE.PointLight(0xf5c451, 5, 10);
    warm.position.set(2.5, -1.5, 3);
    scene.add(key, rim, warm);

    const { ball, spin } = buildBall();
    const { dust, speeds } = buildDust(reduceMotion ? 250 : 650);
    const pool = buildLightPool();
    scene.add(ball, dust, pool);

    let layout = { x: 1.7, y: 0.1, scale: 1.25 };
    function resize() {
      const { clientWidth: w, clientHeight: h } = el;
      if (!w || !h) return;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      // On a phone the ball sits above the headline; on wide screens it sits to the right of it.
      layout = w / h < 0.9 ? { x: 0.9, y: 3.0, scale: 0.62 } : { x: 2.15, y: 0.1, scale: 1.1 };
      camera.position.set(0, 0.35, w / h < 0.9 ? 8.5 : 7);
      camera.updateProjectionMatrix();
    }
    const resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(el);
    resize();

    const pointer = { x: 0, y: 0 };
    const onPointer = (e) => {
      pointer.x = (e.clientX / window.innerWidth) * 2 - 1;
      pointer.y = (e.clientY / window.innerHeight) * 2 - 1;
    };
    window.addEventListener('pointermove', onPointer, { passive: true });

    const timer = new THREE.Timer();
    const dustPositions = dust.geometry.attributes.position;
    function frame(timestamp) {
      timer.update(timestamp);
      const t = timer.getElapsed();
      ball.scale.setScalar(layout.scale);
      ball.position.set(layout.x + Math.sin(t * 0.55) * 0.3, layout.y + Math.sin(t * 0.9) * 0.12, 0);
      // Upright seam, angled towards the viewer, wobbling slightly as a swinging delivery does.
      ball.rotation.set(0.25 + Math.sin(t * 1.3) * 0.06, 1.05 + Math.sin(t * 0.7) * 0.08, 0.32);
      spin.rotation.z = -t * 2.2;
      for (let i = 0; i < speeds.length; i += 1) {
        const y = dustPositions.getY(i) + speeds[i];
        dustPositions.setY(i, y > 4.5 ? -4.5 : y);
      }
      dustPositions.needsUpdate = true;
      camera.position.x += (pointer.x * 0.5 - camera.position.x) * 0.04;
      camera.position.y += (0.35 - pointer.y * 0.3 - camera.position.y) * 0.04;
      target.set(layout.x * 0.35, layout.y * 0.4, 0);
      camera.lookAt(target);
      renderer.render(scene, camera);
    }

    // Render only while the hero is on screen; with reduced motion, draw one still frame.
    const visibility = new IntersectionObserver(([entry]) => {
      renderer.setAnimationLoop(entry.isIntersecting && !reduceMotion ? frame : null);
    });
    visibility.observe(el);
    if (reduceMotion) frame();

    return () => {
      visibility.disconnect();
      resizeObserver.disconnect();
      window.removeEventListener('pointermove', onPointer);
      renderer.setAnimationLoop(null);
      scene.traverse((obj) => {
        obj.geometry?.dispose();
        if (obj.material) {
          obj.material.map?.dispose();
          obj.material.dispose();
        }
      });
      environment.dispose();
      pmrem.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, []);

  return <div ref={mount} className="hero-canvas" />;
}
