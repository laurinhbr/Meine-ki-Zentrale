/**
 * Renderer, Himmel, Licht und Umgebungs-Spiegelungen.
 */
import {
  WebGLRenderer, SRGBColorSpace, ACESFilmicToneMapping, PCFSoftShadowMap, Scene, Mesh, SphereGeometry,
  ShaderMaterial, BackSide, Vector3, Color, HemisphereLight, DirectionalLight, PMREMGenerator, Fog,
  MeshBasicMaterial, CircleGeometry, MeshStandardMaterial, CanvasTexture, AmbientLight, SpotLight,
} from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

export function createRenderer(canvas, quality) {
  const renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.enabled = quality !== 'low';
  renderer.shadowMap.type = PCFSoftShadowMap;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, quality === 'high' ? 2 : quality === 'low' ? 1 : 1.5));
  return renderer;
}

export const SUN_DIR = new Vector3(-0.45, 0.62, 0.35).normalize();
export const HORIZON = new Color(0xcfe0ea);

/** Himmelskuppel mit Farbverlauf und Sonne. */
export function makeSky(sunDir = SUN_DIR) {
  const mat = new ShaderMaterial({
    side: BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      sunDir: { value: sunDir.clone() },
      zenith: { value: new Color(0x3f7fc4) },
      horizon: { value: HORIZON.clone() },
      ground: { value: new Color(0x8a9a86) },
    },
    vertexShader: /* glsl */`
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        gl_Position = p.xyww;
      }`,
    fragmentShader: /* glsl */`
      uniform vec3 sunDir, zenith, horizon, ground;
      varying vec3 vDir;
      void main() {
        vec3 d = normalize(vDir);
        float h = d.y;
        vec3 col = mix(horizon, zenith, pow(clamp(h, 0.0, 1.0), 0.55));
        col = mix(col, ground, smoothstep(0.0, -0.08, h));
        float s = max(dot(d, normalize(sunDir)), 0.0);
        col += vec3(1.0, 0.92, 0.75) * (pow(s, 900.0) * 6.0 + pow(s, 24.0) * 0.28 + pow(s, 4.0) * 0.06);
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new Mesh(new SphereGeometry(5000, 32, 16), mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = -10;
  return mesh;
}

/** Spiegelungs-Umgebung (für Lack und Glas) aus dem Himmel erzeugen. */
export function makeOutdoorEnv(renderer) {
  const pm = new PMREMGenerator(renderer);
  const s = new Scene();
  const sky = makeSky();
  sky.geometry = new SphereGeometry(100, 32, 16);
  s.add(sky);
  const groundDisc = new Mesh(new CircleGeometry(100, 32), new MeshBasicMaterial({ color: 0x55603f }));
  groundDisc.rotation.x = -Math.PI / 2;
  groundDisc.position.y = -2;
  s.add(groundDisc);
  const rt = pm.fromScene(s, 0.02);
  pm.dispose();
  return rt.texture;
}

export function makeStudioEnv(renderer) {
  const pm = new PMREMGenerator(renderer);
  const rt = pm.fromScene(new RoomEnvironment(), 0.04);
  pm.dispose();
  return rt.texture;
}

/** Sonnenlicht mit Schatten, das dem Auto folgt. */
export class SunLight {
  constructor(scene, quality) {
    this.hemi = new HemisphereLight(0xcfe6ff, 0x5b6b45, 0.9);
    scene.add(this.hemi);
    this.sun = new DirectionalLight(0xfff1dc, 2.6);
    this.sun.castShadow = quality !== 'low';
    const size = quality === 'high' ? 4096 : 2048;
    this.sun.shadow.mapSize.set(size, size);
    const r = 55;
    Object.assign(this.sun.shadow.camera, { left: -r, right: r, top: r, bottom: -r, near: 1, far: 400 });
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.04;
    scene.add(this.sun);
    scene.add(this.sun.target);
    this._p = new Vector3();
  }

  follow(target) {
    // In Schattenkarten-Texeln einrasten, damit Schatten nicht flimmern
    const step = 0.5;
    this._p.set(Math.round(target.x / step) * step, Math.round(target.y / step) * step, Math.round(target.z / step) * step);
    this.sun.target.position.copy(this._p);
    this.sun.position.copy(this._p).addScaledVector(SUN_DIR, 150);
    this.sun.target.updateMatrixWorld();
  }
}

export function applyFog(scene, near = 250, far = 1600) {
  scene.fog = new Fog(HORIZON.clone(), near, far);
}

/** Ausstellungsraum für das Menü und die Vorschaubilder. */
export function makeStudio(renderer) {
  const scene = new Scene();
  scene.environment = makeStudioEnv(renderer);
  scene.background = new Color(0x0e1116);
  // Boden mit weichem Lichtkegel
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(256, 256, 10, 256, 256, 256);
  g.addColorStop(0, '#5a606b');
  g.addColorStop(0.45, '#2a2e36');
  g.addColorStop(1, '#0e1116');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 512, 512);
  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  const floor = new Mesh(new CircleGeometry(14, 64), new MeshStandardMaterial({ map: tex, roughness: 0.55, metalness: 0.1 }));
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);
  scene.add(new AmbientLight(0xffffff, 0.15));
  const key = new SpotLight(0xffffff, 260, 40, 0.55, 0.6, 1.6);
  key.position.set(4, 9, 6);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.bias = -0.0003;
  scene.add(key);
  const rim = new DirectionalLight(0x9fc4ff, 1.2);
  rim.position.set(-6, 4, -8);
  scene.add(rim);
  return { scene, floor };
}
