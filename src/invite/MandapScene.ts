import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

export type Quality = 'low' | 'medium' | 'high';
export type MandapHandle = { dispose: () => void; celebrate: () => void };
type Options = { quality: Quality; getProgress: () => number; onTooSlow: () => void; onFirstFrame: () => void };

const PALETTE = {
  vermilion: 0xa8161f, maroon: 0x5c0b14, gold: 0xd4a245, deepGold: 0x9c6b1f, ivory: 0xf6ead2,
  blush: 0xf2b8b0, marigold: 0xf28a12, yellow: 0xf7c234, jasmine: 0xfff6e6, rose: 0xd9415a, clay: 0x9a4a24,
};
const TIERS: Record<Quality, { dpr: number; petals: number; strands: number; curtain: number; bloom: boolean; aa: boolean }> = {
  low: { dpr: 1.25, petals: 90, strands: 5, curtain: 22, bloom: false, aa: false },
  medium: { dpr: 1.5, petals: 170, strands: 7, curtain: 34, bloom: false, aa: true },
  high: { dpr: 1.75, petals: 260, strands: 9, curtain: 46, bloom: true, aa: true },
};
const rand = (a: number, b: number) => a + Math.random() * (b - a);

/* ---------- glowing point sprites (fairy lights, flames, diya wicks, gold dust) ---------- */
const glowVertex = /* glsl */ `
  attribute float aSize; attribute float aPhase; attribute vec3 aColor;
  uniform float uTime; uniform float uScale; uniform float uTwinkle; uniform float uBoost; uniform float uRise;
  varying vec3 vColor; varying float vAlpha;
  void main() {
    vec3 p = position;
    float life = fract(uTime * 0.55 + aPhase);
    p.y += uRise * life;                       // flame particles drift up and fade
    p.x += uRise * 0.06 * sin(uTime * 7.0 + aPhase * 30.0);
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    float tw = 1.0 - uTwinkle + uTwinkle * (0.55 + 0.45 * sin(uTime * (1.4 + fract(aPhase * 7.3) * 2.6) + aPhase * 40.0));
    float fade = uRise > 0.0 ? (1.0 - life) : 1.0;
    vAlpha = tw * fade * (1.0 + uBoost);
    vColor = aColor;
    gl_PointSize = aSize * uScale * (uRise > 0.0 ? (1.0 - 0.6 * life) : 1.0) / -mv.z;
    gl_Position = projectionMatrix * mv;
  }`;
const glowFragment = /* glsl */ `
  varying vec3 vColor; varying float vAlpha;
  void main() {
    float d = length(gl_PointCoord - 0.5) * 2.0;
    float core = smoothstep(1.0, 0.0, d);
    float a = pow(core, 2.2) * vAlpha;
    if (a < 0.01) discard;
    gl_FragColor = vec4(vColor * (0.6 + 0.8 * pow(core, 6.0)), a);
  }`;

function glowPoints(
  positions: number[], colors: THREE.Color[], sizes: number[],
  opts: { twinkle?: number; rise?: number } = {},
) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('aColor', new THREE.Float32BufferAttribute(colors.flatMap((c) => [c.r, c.g, c.b]), 3));
  g.setAttribute('aSize', new THREE.Float32BufferAttribute(sizes, 1));
  g.setAttribute('aPhase', new THREE.Float32BufferAttribute(sizes.map(() => Math.random()), 1));
  const m = new THREE.ShaderMaterial({
    vertexShader: glowVertex, fragmentShader: glowFragment, transparent: true, depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: { uTime: { value: 0 }, uScale: { value: 300 }, uTwinkle: { value: opts.twinkle ?? 0.6 }, uBoost: { value: 0 }, uRise: { value: opts.rise ?? 0 } },
  });
  return new THREE.Points(g, m);
}

/* ---------- procedural textures ---------- */
function rangoliTexture() {
  const size = 1024; const c = document.createElement('canvas'); c.width = c.height = size;
  const x = c.getContext('2d')!; const mid = size / 2;
  x.fillStyle = '#7a1820'; x.fillRect(0, 0, size, size);
  const ring = (r: number, petals: number, len: number, w: number, color: string, rot = 0) => {
    x.fillStyle = color;
    for (let i = 0; i < petals; i++) {
      const a = rot + (i / petals) * Math.PI * 2;
      x.save(); x.translate(mid + Math.cos(a) * r, mid + Math.sin(a) * r); x.rotate(a + Math.PI / 2);
      x.beginPath(); x.ellipse(0, 0, w, len, 0, 0, Math.PI * 2); x.fill(); x.restore();
    }
  };
  const disc = (r: number, color: string) => { x.fillStyle = color; x.beginPath(); x.arc(mid, mid, r, 0, Math.PI * 2); x.fill(); };
  disc(500, '#8c1d24'); disc(470, '#f28a12'); disc(440, '#a8161f');
  ring(405, 36, 34, 15, '#f7c234'); ring(405, 36, 16, 7, '#fff6e6');
  disc(350, '#5c0b14'); ring(300, 24, 46, 20, '#f2b8b0', Math.PI / 24); ring(300, 24, 24, 9, '#d9415a', Math.PI / 24);
  disc(230, '#f28a12'); ring(190, 16, 40, 18, '#fff6e6'); disc(140, '#a8161f'); ring(110, 12, 26, 12, '#f7c234', 0.2);
  disc(60, '#d4a245'); disc(30, '#fff6e6');
  x.strokeStyle = 'rgba(255,246,230,.55)'; x.lineWidth = 3;
  for (const r of [470, 352, 232, 142]) { x.beginPath(); x.arc(mid, mid, r, 0, Math.PI * 2); x.stroke(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}

/* ---------- geometry builders ---------- */
function pillarGeometry() {
  const pts: [number, number][] = [
    [0, 0], [0.34, 0], [0.34, 0.12], [0.3, 0.16], [0.3, 0.26], [0.22, 0.32], [0.2, 0.42], [0.24, 0.46], [0.17, 0.52],
    [0.15, 1.0], [0.19, 1.04], [0.15, 1.08], [0.14, 1.7], [0.19, 1.74], [0.14, 1.78], [0.135, 2.45], [0.18, 2.5],
    [0.15, 2.56], [0.24, 2.7], [0.3, 2.82], [0.3, 2.9], [0.22, 2.94], [0, 2.94],
  ];
  return new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), 24);
}
function kalashGeometry(scale = 1) {
  const pts: [number, number][] = [[0, 0], [0.08, 0], [0.1, 0.03], [0.16, 0.1], [0.17, 0.17], [0.12, 0.25], [0.07, 0.28], [0.09, 0.32], [0, 0.32]];
  return new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r * scale, y * scale)), 20);
}
function diyaGeometry() {
  const pts: [number, number][] = [[0, 0], [0.07, 0], [0.11, 0.03], [0.12, 0.06], [0.1, 0.065], [0.05, 0.035], [0, 0.035]];
  return new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), 14);
}
/** A swag of fabric between two points: sagging catenary with vertical folds. */
function swagGeometry(width: number, height: number, sag: number, folds: number) {
  const g = new THREE.PlaneGeometry(width, height, 48, 10);
  const p = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i);
    const u = x / (width / 2); const v = (height / 2 - y) / height; // v: 0 top → 1 bottom
    const drop = sag * (1 - u * u) * (0.35 + 0.65 * v);
    p.setY(i, y - drop);
    p.setZ(i, Math.sin(x * folds) * 0.05 * (0.3 + v) + v * v * 0.12);
  }
  g.computeVertexNormals(); return g;
}
function petalGeometry() {
  const s = new THREE.Shape();
  s.moveTo(0, -0.06); s.bezierCurveTo(0.05, -0.04, 0.055, 0.04, 0, 0.07); s.bezierCurveTo(-0.055, 0.04, -0.05, -0.04, 0, -0.06);
  const g = new THREE.ShapeGeometry(s, 6);
  const p = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) p.setZ(i, (p.getX(i) ** 2) * 6); // cupped
  g.computeVertexNormals(); return g;
}
function catenary(a: THREE.Vector3, b: THREE.Vector3, sag: number, n: number) {
  const out: THREE.Vector3[] = [];
  for (let i = 0; i <= n; i++) { const t = i / n; const p = a.clone().lerp(b, t); p.y -= sag * 4 * t * (1 - t); out.push(p); }
  return out;
}

export function createMandapScene(host: HTMLElement, opts: Options): MandapHandle {
  let tier = TIERS[opts.quality];
  const renderer = new THREE.WebGLRenderer({ antialias: tier.aa, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, tier.dpr));
  renderer.setSize(host.clientWidth, host.clientHeight);
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  host.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0x2a0f1c, 0.03);
  const camera = new THREE.PerspectiveCamera(46, host.clientWidth / host.clientHeight, 0.1, 120);
  const disposables: { dispose: () => void }[] = [];
  const keep = <T extends { dispose: () => void }>(x: T) => { disposables.push(x); return x; };
  const timed: THREE.ShaderMaterial[] = [];
  const glow = (...args: Parameters<typeof glowPoints>) => {
    const pts = glowPoints(...args); keep(pts.geometry); timed.push(keep(pts.material as THREE.ShaderMaterial)); return pts;
  };

  /* sky dome: dusk gradient with a warm horizon */
  const sky = new THREE.Mesh(keep(new THREE.SphereGeometry(80, 32, 16)), keep(new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: `varying vec3 vP; void main(){ float h = vP.y;
      vec3 top = vec3(0.05,0.03,0.11); vec3 mid = vec3(0.22,0.07,0.17); vec3 hor = vec3(0.62,0.22,0.14);
      vec3 c = mix(hor, mid, smoothstep(-0.02, 0.18, h)); c = mix(c, top, smoothstep(0.18, 0.7, h));
      gl_FragColor = vec4(c, 1.0); }`,
  })));
  scene.add(sky);

  /* lights */
  scene.add(new THREE.HemisphereLight(0x7a5aa8, 0x3a160c, 0.9));
  const key = new THREE.DirectionalLight(0xffc48a, 1.6); key.position.set(6, 9, 7); scene.add(key);
  const rim = new THREE.DirectionalLight(0xff7a8a, 0.8); rim.position.set(-7, 4, -6); scene.add(rim);
  const fire = new THREE.PointLight(0xff8a3a, 14, 9, 1.6); fire.position.set(0, 0.95, 0); scene.add(fire);
  const canopyGlow = new THREE.PointLight(0xffd9a0, 10, 7, 1.5); canopyGlow.position.set(0, 3.0, 0); scene.add(canopyGlow);

  /* materials */
  const mat = {
    gold: keep(new THREE.MeshStandardMaterial({ color: PALETTE.gold, metalness: 0.85, roughness: 0.32, emissive: PALETTE.deepGold, emissiveIntensity: 0.12 })),
    ivory: keep(new THREE.MeshStandardMaterial({ color: PALETTE.ivory, roughness: 0.55, metalness: 0.05 })),
    red: keep(new THREE.MeshStandardMaterial({ color: PALETTE.vermilion, roughness: 0.62, emissive: PALETTE.maroon, emissiveIntensity: 0.25, side: THREE.DoubleSide })),
    blush: keep(new THREE.MeshStandardMaterial({ color: PALETTE.blush, roughness: 0.8, transparent: true, opacity: 0.9, side: THREE.DoubleSide, emissive: 0x5a1f22, emissiveIntensity: 0.25 })),
    ground: keep(new THREE.MeshStandardMaterial({ color: 0x241011, roughness: 0.95 })),
    stone: keep(new THREE.MeshStandardMaterial({ color: 0xe9d6b6, roughness: 0.7 })),
    clay: keep(new THREE.MeshStandardMaterial({ color: PALETTE.clay, roughness: 0.85 })),
    copper: keep(new THREE.MeshStandardMaterial({ color: 0xb4662e, metalness: 0.7, roughness: 0.4 })),
    flower: keep(new THREE.MeshStandardMaterial({ roughness: 0.75, emissive: 0x4a1a00, emissiveIntensity: 0.35 })),
    petal: keep(new THREE.MeshStandardMaterial({ roughness: 0.7, side: THREE.DoubleSide, emissive: 0x3a0a10, emissiveIntensity: 0.3 })),
  };

  /* ground + platform + rangoli */
  const ground = new THREE.Mesh(keep(new THREE.CircleGeometry(60, 48)), mat.ground); ground.rotation.x = -Math.PI / 2; scene.add(ground);
  const plinth = new THREE.Mesh(keep(new THREE.CylinderGeometry(3.55, 3.7, 0.3, 8)), mat.stone); plinth.rotation.y = Math.PI / 8; plinth.position.y = 0.15; scene.add(plinth);
  const trim = new THREE.Mesh(keep(new THREE.TorusGeometry(3.62, 0.035, 6, 8)), mat.gold); trim.rotation.set(Math.PI / 2, 0, Math.PI / 8); trim.position.y = 0.3; scene.add(trim);
  const rangoliTex = keep(rangoliTexture());
  const rangoli = new THREE.Mesh(keep(new THREE.CircleGeometry(2.6, 64)), keep(new THREE.MeshStandardMaterial({ map: rangoliTex, roughness: 0.9 })));
  rangoli.rotation.x = -Math.PI / 2; rangoli.position.y = 0.305; scene.add(rangoli);

  /* pillars */
  const P = 1.95; const TOP = 0.3 + 2.94;
  const pillarGeo = keep(pillarGeometry());
  const corners = [[P, P], [-P, P], [P, -P], [-P, -P]] as const;
  for (const [x, z] of corners) {
    const p = new THREE.Mesh(pillarGeo, mat.ivory); p.position.set(x, 0.3, z); scene.add(p);
    for (const y of [0.42, 1.04, 1.74, 2.5]) {
      const band = new THREE.Mesh(keep(new THREE.TorusGeometry(y > 2 ? 0.17 : 0.2, 0.025, 6, 24)), mat.gold);
      band.rotation.x = Math.PI / 2; band.position.set(x, 0.3 + y, z); scene.add(band);
    }
  }

  /* canopy: gold frame, sagging cloth ceiling, pyramid roof, kalash */
  const beamGeo = keep(new THREE.BoxGeometry(2 * P + 0.5, 0.16, 0.16));
  for (const [z, rot] of [[P, 0], [-P, 0], [0, Math.PI / 2]] as const) {
    if (rot === 0) { const b = new THREE.Mesh(beamGeo, mat.gold); b.position.set(0, TOP + 0.08, z); scene.add(b); }
    else for (const x of [P, -P]) { const b = new THREE.Mesh(beamGeo, mat.gold); b.rotation.y = rot; b.position.set(x, TOP + 0.08, 0); scene.add(b); }
  }
  const ceiling = new THREE.PlaneGeometry(2 * P, 2 * P, 24, 24);
  { const p = ceiling.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) { const u = p.getX(i) / P, v = p.getY(i) / P; p.setZ(i, -0.45 * (1 - u * u) * (1 - v * v)); }
    ceiling.computeVertexNormals(); }
  const ceilingMesh = new THREE.Mesh(keep(ceiling), mat.red); ceilingMesh.rotation.x = Math.PI / 2; ceilingMesh.position.y = TOP + 0.02; scene.add(ceilingMesh);
  const roof = new THREE.Mesh(keep(new THREE.ConeGeometry(2 * P * 0.78, 1.35, 4, 1, true)), mat.red);
  roof.rotation.y = Math.PI / 4; roof.position.y = TOP + 0.16 + 0.675; scene.add(roof);
  const roofEdge = new THREE.LineSegments(keep(new THREE.EdgesGeometry(roof.geometry)), keep(new THREE.LineBasicMaterial({ color: PALETTE.gold })));
  roofEdge.rotation.copy(roof.rotation); roofEdge.position.copy(roof.position); scene.add(roofEdge);
  const topKalash = new THREE.Mesh(keep(kalashGeometry(1.6)), mat.gold); topKalash.position.y = TOP + 1.45; scene.add(topKalash);

  /* fabric swags between pillars (front/back/sides) */
  const swag = keep(swagGeometry(2 * P, 0.7, 0.55, 22));
  for (const [x, z, ry] of [[0, P, 0], [0, -P, 0], [P, 0, Math.PI / 2], [-P, 0, Math.PI / 2]] as const) {
    const m = new THREE.Mesh(swag, mat.blush); m.position.set(x, TOP - 0.3, z); m.rotation.y = ry; scene.add(m);
    const inner = new THREE.Mesh(swag, mat.red); inner.scale.set(0.98, 0.55, 1); inner.position.set(x, TOP - 0.12, z + (ry ? 0 : Math.sign(z) * 0.04)); inner.rotation.y = ry; scene.add(inner);
  }
  /* corner drapes falling down each pillar */
  const drape = keep(swagGeometry(0.7, 2.9, 0.0, 30));
  for (const [x, z] of corners) {
    const m = new THREE.Mesh(drape, mat.blush); m.position.set(x * 1.08, TOP - 1.45, z * 1.08); m.lookAt(x * 3, TOP - 1.45, z * 3); scene.add(m);
  }

  /* marigold: garland spirals on pillars + hanging ladis from the canopy edge */
  const flowerSpots: { p: THREE.Vector3; c: number; s: number }[] = [];
  for (const [x, z] of corners) {
    for (let t = 0; t < 120; t++) {
      const a = t * 0.42; const y = 0.55 + t * 0.0205;
      flowerSpots.push({ p: new THREE.Vector3(x + Math.cos(a) * 0.19, 0.3 + y, z + Math.sin(a) * 0.19), c: t % 7 === 0 ? PALETTE.jasmine : t % 2 ? PALETTE.marigold : PALETTE.yellow, s: 0.05 });
    }
  }
  const edge = P + 0.12;
  for (let side = 0; side < 4; side++) {
    for (let k = 0; k < tier.strands; k++) {
      const t = (k + 0.5) / tier.strands * 2 - 1; const len = 0.6 + 0.5 * (1 - Math.abs(t)) + rand(0, 0.15);
      const along = t * P;
      const [sx, sz] = side === 0 ? [along, edge] : side === 1 ? [along, -edge] : side === 2 ? [edge, along] : [-edge, along];
      for (let y = 0; y < len; y += 0.085) {
        const idx = Math.round(y / 0.085);
        flowerSpots.push({ p: new THREE.Vector3(sx, TOP - 0.05 - y, sz), c: idx % 6 === 5 ? PALETTE.rose : idx % 2 ? PALETTE.marigold : PALETTE.yellow, s: 0.048 });
      }
    }
  }
  const flowerGeo = keep(new THREE.IcosahedronGeometry(1, 1));
  const flowers = new THREE.InstancedMesh(flowerGeo, mat.flower, flowerSpots.length);
  { const d = new THREE.Object3D(); const col = new THREE.Color();
    flowerSpots.forEach((f, i) => { d.position.copy(f.p); d.rotation.set(rand(0, 6), rand(0, 6), 0); d.scale.setScalar(f.s * rand(0.85, 1.15)); d.updateMatrix(); flowers.setMatrixAt(i, d.matrix); flowers.setColorAt(i, col.set(f.c)); }); }
  scene.add(flowers);

  /* havan kund with fire, two seats, kalash */
  const kund = new THREE.Group();
  [[0.62, 0.12], [0.5, 0.12], [0.38, 0.12]].forEach(([w, h], i) => {
    const step = new THREE.Mesh(keep(new THREE.BoxGeometry(w * 2, h, w * 2)), mat.copper); step.position.y = 0.3 + h / 2 + i * h; kund.add(step);
  });
  scene.add(kund);
  const flame = glow(
    Array.from({ length: 70 }, () => [rand(-0.18, 0.18), 0.68 + rand(0, 0.08), rand(-0.18, 0.18)]).flat(),
    Array.from({ length: 70 }, (_, i) => new THREE.Color(i % 3 ? 0xff8a2a : 0xffd36a)),
    Array.from({ length: 70 }, () => rand(0.9, 1.6)),
    { twinkle: 0.2, rise: 0.75 },
  );
  scene.add(flame);
  const seatGeo = keep(new RoundedBoxGeometry(0.75, 0.18, 0.6, 3, 0.07));
  for (const x of [-0.6, 0.6]) {
    const seat = new THREE.Mesh(seatGeo, mat.red); seat.position.set(x, 0.39, 1.25); scene.add(seat);
    const back = new THREE.Mesh(keep(new RoundedBoxGeometry(0.75, 0.5, 0.12, 3, 0.05)), mat.gold); back.position.set(x, 0.6, 1.58); scene.add(back);
  }
  const kalash = new THREE.Mesh(keep(kalashGeometry(1.1)), mat.copper); kalash.position.set(0.95, 0.3, -0.7); scene.add(kalash);

  /* diyas around the platform */
  const diyaGeo = keep(diyaGeometry());
  const diyaFlames: number[] = []; const diyaCount = 20;
  for (let i = 0; i < diyaCount; i++) {
    const a = (i / diyaCount) * Math.PI * 2; const r = 3.25;
    const d = new THREE.Mesh(diyaGeo, mat.clay); d.position.set(Math.cos(a) * r, 0.3, Math.sin(a) * r); scene.add(d);
    diyaFlames.push(Math.cos(a) * r, 0.42, Math.sin(a) * r);
  }
  scene.add(glow(diyaFlames, Array.from({ length: diyaCount }, () => new THREE.Color(0xffb347)), Array.from({ length: diyaCount }, () => 1.3), { twinkle: 0.35 }));

  /* fairy lights: catenaries from the canopy out to the dark + a light curtain behind (like the photo) */
  const lightPos: number[] = []; const lightCol: THREE.Color[] = []; const lightSize: number[] = [];
  const warm = [0xffd28a, 0xffe7b8, 0xffb86b];
  const addLights = (pts: THREE.Vector3[], size: number) => pts.forEach((p) => { lightPos.push(p.x, p.y, p.z); lightCol.push(new THREE.Color(warm[Math.floor(Math.random() * 3)])); lightSize.push(size * rand(0.8, 1.2)); });
  for (const [x, z] of corners) {
    addLights(catenary(new THREE.Vector3(x, TOP + 0.6, z), new THREE.Vector3(x * 4.2, 5.2, z * 4.2), 0.9, 40), 0.5);
    addLights(catenary(new THREE.Vector3(x, TOP + 0.6, z), new THREE.Vector3(x * 4.2, 5.2, -z * 0.2 + z * 0.1), 1.1, 34), 0.45);
  }
  addLights(corners.map(([x, z]) => new THREE.Vector3(x, TOP + 0.2, z)), 0.7);
  for (let s = 0; s < tier.curtain; s++) {
    const x = -13 + (26 * s) / (tier.curtain - 1); const z = -9 - Math.abs(x) * 0.25 + rand(-0.4, 0.4); const len = rand(4, 7.5);
    for (let y = 0; y < len; y += 0.32) addLights([new THREE.Vector3(x + Math.sin(y) * 0.05, 8.5 - y, z)], 0.55);
  }
  const fairy = glow(lightPos, lightCol, lightSize, { twinkle: 0.55 }); scene.add(fairy);

  /* distant bokeh + gold dust */
  const bokehN = 70;
  scene.add(glow(
    Array.from({ length: bokehN }, () => { const a = rand(0, Math.PI * 2); const r = rand(16, 30); return [Math.cos(a) * r, rand(0.5, 9), Math.sin(a) * r]; }).flat(),
    Array.from({ length: bokehN }, () => new THREE.Color(Math.random() > 0.3 ? 0xffc77a : 0xff8fa0)),
    Array.from({ length: bokehN }, () => rand(4, 9)), { twinkle: 0.3 },
  ));
  const dustN = 260;
  const dust = glow(
    Array.from({ length: dustN }, () => [rand(-7, 7), rand(0.4, 7), rand(-7, 7)]).flat(),
    Array.from({ length: dustN }, () => new THREE.Color(0xffd98a)), Array.from({ length: dustN }, () => rand(0.12, 0.3)), { twinkle: 0.9 },
  );
  scene.add(dust);

  /* falling petals */
  const petalGeo = keep(petalGeometry());
  const petalMax = 420;
  const petals = new THREE.InstancedMesh(petalGeo, mat.petal, petalMax);
  const petalState = Array.from({ length: petalMax }, () => ({
    p: new THREE.Vector3(rand(-8, 8), rand(0, 10), rand(-8, 8)), v: rand(0.25, 0.55), spin: new THREE.Vector3(rand(-2, 2), rand(-2, 2), rand(-2, 2)),
    r: new THREE.Euler(rand(0, 6), rand(0, 6), rand(0, 6)), sway: rand(0, 6), s: rand(0.8, 1.5),
  }));
  { const col = new THREE.Color(); const tones = [PALETTE.rose, PALETTE.marigold, PALETTE.yellow, 0xc21f3a, PALETTE.blush];
    for (let i = 0; i < petalMax; i++) petals.setColorAt(i, col.set(tones[i % tones.length])); }
  let petalCount = tier.petals; petals.count = petalCount;
  scene.add(petals);
  /* resting petals on the platform */
  const restN = 160; const resting = new THREE.InstancedMesh(petalGeo, mat.petal, restN);
  { const d = new THREE.Object3D(); const col = new THREE.Color();
    for (let i = 0; i < restN; i++) { const a = rand(0, Math.PI * 2); const r = rand(2.65, 3.5); d.position.set(Math.cos(a) * r, 0.31, Math.sin(a) * r); d.rotation.set(-Math.PI / 2, 0, rand(0, 6)); d.scale.setScalar(rand(0.9, 1.4)); d.updateMatrix(); resting.setMatrixAt(i, d.matrix); resting.setColorAt(i, col.set(i % 3 ? PALETTE.rose : PALETTE.marigold)); } }
  scene.add(resting);

  /* camera: an orbit around the mandap keyed to scroll (polar keyframes, so it never cuts through it) */
  const KEYS = [
    // progress, angle (deg), radius, height, look-at height
    [0.0, 0, 12.5, 2.2, 4.3], [0.22, 38, 9.5, 2.4, 2.0], [0.48, 150, 10, 3.8, 1.9],
    [0.74, 245, 8.2, 2.2, 2.3], [1.0, 360, 13.5, 6.0, 1.4],
  ] as const;
  const ease = (x: number) => x * x * (3 - 2 * x);
  const cameraAt = (p: number, pos: THREE.Vector3, target: THREE.Vector3, portrait: boolean) => {
    let i = 0; while (i < KEYS.length - 2 && p > KEYS[i + 1][0]) i++;
    const a = KEYS[i], b = KEYS[i + 1]; const t = ease(Math.min(1, Math.max(0, (p - a[0]) / (b[0] - a[0]))));
    const lerp = (k: 1 | 2 | 3 | 4) => a[k] + (b[k] - a[k]) * t;
    const ang = THREE.MathUtils.degToRad(lerp(1)); const r = lerp(2) * (portrait ? 1.18 : 1);
    pos.set(Math.sin(ang) * r, lerp(3), Math.cos(ang) * r);
    // landscape screens: tilt the opening shot up so the names sit above the canopy
    target.set(0, lerp(4) + (portrait ? 0 : 1.6 * Math.max(0, 1 - p / 0.22)), 0);
  };
  let composer: EffectComposer | null = null;
  const setupBloom = () => {
    composer?.dispose(); composer = null;
    if (!tier.bloom) return;
    composer = new EffectComposer(renderer);
    composer.addPass(new RenderPass(scene, camera));
    composer.addPass(new UnrealBloomPass(new THREE.Vector2(host.clientWidth, host.clientHeight), 0.55, 0.6, 0.82));
    composer.addPass(new OutputPass());
  };
  setupBloom();

  const resize = () => {
    const w = host.clientWidth, h = host.clientHeight; if (!w || !h) return;
    camera.aspect = w / h;
    camera.fov = w / h < 0.8 ? 62 : 46; // portrait phones need a wider lens to fit the mandap
    camera.updateProjectionMatrix(); renderer.setSize(w, h); composer?.setSize(w, h);
    const scale = h * renderer.getPixelRatio() * 0.5;
    timed.forEach((m) => { m.uniforms.uScale.value = scale; });
  };
  resize();
  window.addEventListener('resize', resize);

  // A background tab produces no frames but time still passes; restart the perf window when we come back.
  const onVisibility = () => { if (!document.hidden && frames > 0) { frames = 0; clock.getDelta(); } };
  document.addEventListener('visibilitychange', onVisibility);
  const pointer = new THREE.Vector2();
  const onPointer = (e: PointerEvent) => pointer.set(e.clientX / window.innerWidth - 0.5, e.clientY / window.innerHeight - 0.5);
  window.addEventListener('pointermove', onPointer, { passive: true });

  /* loop */
  const clock = new THREE.Clock();
  let smooth = opts.getProgress(); let raf = 0; let frames = 0; let boost = 0; let firstFrame = false;
  let perfStart = 0; let perfFrames = 0; let downgraded = false; let disposed = false;
  const d = new THREE.Object3D(); const camPos = new THREE.Vector3(); const look = new THREE.Vector3();

  const downgrade = () => {
    tier = TIERS.low; downgraded = true;
    renderer.setPixelRatio(1); petalCount = Math.min(petalCount, 60); petals.count = petalCount; setupBloom(); resize();
  };

  const forceSlow = /[?&]mandap=slow\b/.test(window.location.search);
  const tick = () => {
    raf = requestAnimationFrame(tick);
    if (document.hidden) return;
    if (forceSlow && frames > 45) { downgraded = true; opts.onTooSlow(); return; }
    const dt = Math.min(clock.getDelta(), 0.1); const t = clock.elapsedTime; frames++;

    smooth += (opts.getProgress() - smooth) * Math.min(1, dt * 3.2);
    cameraAt(smooth, camPos, look, camera.aspect < 0.8);
    camPos.x += Math.sin(t * 0.15) * 0.25 + pointer.x * 0.6; camPos.y += Math.sin(t * 0.21) * 0.08 - pointer.y * 0.3;
    camera.position.copy(camPos); camera.lookAt(look);

    boost = Math.max(0, boost - dt * 0.3);
    for (const m of timed) { m.uniforms.uTime.value = t; m.uniforms.uBoost.value = boost; }
    fire.intensity = 12 + Math.sin(t * 13) * 2 + Math.sin(t * 7.3) * 1.5 + boost * 10;
    canopyGlow.intensity = 9 + boost * 8;
    dust.rotation.y = t * 0.02; fairy.position.y = Math.sin(t * 0.6) * 0.02;

    for (let i = 0; i < petalCount; i++) {
      const s = petalState[i];
      s.p.y -= s.v * dt * (1 + boost * 1.5); s.p.x += Math.sin(t * 0.8 + s.sway) * dt * 0.35; s.p.z += Math.cos(t * 0.6 + s.sway) * dt * 0.2;
      s.r.x += s.spin.x * dt; s.r.y += s.spin.y * dt; s.r.z += s.spin.z * dt;
      if (s.p.y < 0.05) { s.p.set(rand(-8, 8), rand(8, 10), rand(-8, 8)); }
      d.position.copy(s.p); d.rotation.copy(s.r); d.scale.setScalar(s.s); d.updateMatrix(); petals.setMatrixAt(i, d.matrix);
    }
    petals.instanceMatrix.needsUpdate = true;

    if (composer) composer.render(); else renderer.render(scene, camera);

    if (!firstFrame) { firstFrame = true; opts.onFirstFrame(); }
    // Watchdog: after warm-up, measure ~2.5s of frames. Step down once; give up if still slow.
    if (frames === 40) { perfStart = performance.now(); perfFrames = 0; }
    if (frames > 40) {
      perfFrames++;
      const elapsed = performance.now() - perfStart;
      if (elapsed > 2500) {
        const fps = (perfFrames * 1000) / elapsed;
        if (fps < 22 && !downgraded) { downgrade(); frames = 0; }
        else if (fps < 18 && downgraded) { opts.onTooSlow(); }
        else frames = -1e9; // healthy: stop measuring
      }
    }
  };
  tick();

  return {
    celebrate: () => {
      boost = 1.6;
      const burst = Math.min(petalMax, petalCount + 160);
      for (let i = 0; i < burst; i++) petalState[i].p.set(rand(-4, 4), rand(5, 9), rand(-4, 4));
      petalCount = burst; petals.count = burst;
      window.setTimeout(() => { if (!disposed) { petalCount = tier.petals; petals.count = petalCount; } }, 9000);
    },
    dispose: () => {
      if (disposed) return; disposed = true;
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', resize); window.removeEventListener('pointermove', onPointer); document.removeEventListener('visibilitychange', onVisibility);
      composer?.dispose(); disposables.forEach((x) => x.dispose()); petals.dispose(); resting.dispose(); flowers.dispose();
      renderer.dispose(); renderer.forceContextLoss(); renderer.domElement.remove();
    },
  };
}
