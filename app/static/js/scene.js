// Domik landing: a 3D family morning that plays as you scroll.
// Everything is a pure function of the scroll position p (0..1):
// scroll down and the story goes forward, scroll up and it plays backwards.
// Models: Kenney "Mini Characters", "Cube Pets", "Furniture Kit", "Nature Kit" (CC0, kenney.nl).
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

const canvas = document.getElementById("scene");
const story = document.getElementById("story");
const loading = document.getElementById("loading");
const captions = [...document.querySelectorAll(".caption[data-from]")];
const progressBar = document.querySelector(".story-progress span");
const stats = JSON.parse(document.getElementById("landing-stats").textContent);
const isSmall = window.matchMedia("(max-width: 700px)").matches;
const MODELS = new URL("../models/", import.meta.url).href;

// The "chaos" palette, same as the CSS
const C = {
  lime: 0xc6ff00, pink: 0xff00a8, blue: 0x0011ff, orange: 0xff5e00, purple: 0x7b00ff,
  cyan: 0x00ffd5, brown: 0x6b3e1f, yellow: 0xfff200, ink: 0x111111, paper: 0xfffdf2, white: 0xffffff,
};

// ---------- small math helpers ----------
const clamp01 = (x) => Math.min(1, Math.max(0, x));
const smooth = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;
const lerpAngle = (a, b, t) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * t;
function rng(seed) { // small seeded random, so the garden looks the same every visit
  return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

function startFallback() {
  document.body.classList.add("no-webgl");
  loading.classList.add("hidden");
  captions.forEach((c) => { c.style.opacity = 1; c.style.setProperty("--o", 1); });
}

let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
} catch (err) {
  startFallback();
}

// ---------- model loading ----------
const FILES = {
  dad: "people/character-male-f", mom: "people/character-female-b",
  boy: "people/character-male-a", girl: "people/character-female-c",
  cat: "pets/animal-cat", dog: "pets/animal-dog",
  table: "furniture/table", chair: "furniture/chairCushion", rug: "furniture/rugRectangle",
  cabinet: "furniture/kitchenCabinet", upper: "furniture/kitchenCabinetUpper",
  fridge: "furniture/kitchenFridgeLarge", machine: "furniture/kitchenCoffeeMachine",
  toaster: "furniture/toaster", radio: "furniture/radio", lamp: "furniture/lampSquareCeiling",
  plant: "furniture/pottedPlant", plantSmall: "furniture/plantSmall2", doormat: "furniture/rugDoormat",
  books: "furniture/books", coatRack: "furniture/coatRackStanding",
  treeA: "nature/tree_detailed", treeB: "nature/tree_oak", treeC: "nature/tree_default", treeD: "nature/tree_fat",
  pineA: "nature/tree_pineRoundC", pineB: "nature/tree_pineRoundE", treeTall: "nature/tree_tall",
  bush: "nature/plant_bush", bushBig: "nature/plant_bushLarge", bushDetail: "nature/plant_bushDetailed",
  bushSmall: "nature/plant_bushSmall", grass: "nature/grass", grassBig: "nature/grass_large", leafs: "nature/grass_leafs",
  flowerP: "nature/flower_purpleA", flowerR: "nature/flower_redA", flowerY: "nature/flower_yellowA", flowerY2: "nature/flower_yellowB",
  rockA: "nature/rock_smallA", rockC: "nature/rock_smallC", stoneBig: "nature/stone_largeA",
  pathStone: "nature/path_stone", fence: "nature/fence_simple", gate: "nature/fence_gate",
  mushroom: "nature/mushroom_red", log: "nature/log",
};

async function loadModels() {
  const loader = new GLTFLoader();
  const names = Object.keys(FILES);
  let done = 0;
  const out = {};
  await Promise.all(names.map(async (name) => {
    out[name] = await loader.loadAsync(`${MODELS}${FILES[name]}.glb`);
    done++;
    loading.textContent = `Building the house… ${Math.round((done / names.length) * 100)}%`;
  }));
  return out;
}

async function init() {
  const models = await loadModels();

  let pixelRatio = Math.min(window.devicePixelRatio, isSmall ? 1.25 : 1.5);
  renderer.setPixelRatio(pixelRatio);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.95;

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.35;
  scene.fog = new THREE.Fog(0x2a0a55, 26, 75);

  const camera = new THREE.PerspectiveCamera(45, 1, 0.05, 300);
  const world = new THREE.Group();
  scene.add(world);
  const scenery = new THREE.Group();   // everything that never moves: glued into a few big meshes below
  world.add(scenery);

  // ---------- helpers ----------
  const FLOOR = 0.1;          // top of the house floor
  const FURN = 2.1;           // Kenney furniture is tiny: scale it to metres
  function shadows(obj, cast = true, receive = true) {
    obj.traverse((o) => { if (o.isMesh) { o.castShadow = cast; o.receiveShadow = receive; } });
    return obj;
  }
  // Put a copy of a model on the ground, centred on (x, z), turned by rot
  function place(name, { x = 0, y = 0, z = 0, rot = 0, s = FURN, parent = scenery, cast = true } = {}) {
    const obj = models[name].scene.clone(true);
    obj.scale.setScalar(s);
    const box = new THREE.Box3().setFromObject(obj);
    const c = box.getCenter(new THREE.Vector3());
    obj.position.set(-c.x, -box.min.y, -c.z);
    const wrap = new THREE.Group();
    wrap.add(obj);
    wrap.position.set(x, y, z);
    wrap.rotation.y = rot;
    wrap.userData.size = box.getSize(new THREE.Vector3());
    parent.add(shadows(wrap, cast));
    return wrap;
  }
  function std(color, extra = {}) { return new THREE.MeshStandardMaterial({ color, roughness: 0.85, ...extra }); }
  function box(w, h, d, material, x, y, z, parent = world) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
    m.position.set(x, y, z);
    m.castShadow = m.receiveShadow = true;
    parent.add(m);
    return m;
  }
  function canvasTexture(w, h, draw, repeat) {
    const c = document.createElement("canvas");
    c.width = w; c.height = h;
    draw(c.getContext("2d"), w, h);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(...repeat); }
    return t;
  }

  // ---------- sky: gradient dome, twinkling stars, moon and sun ----------
  const skyUniforms = {
    top: { value: new THREE.Color(0x07021f) }, mid: { value: new THREE.Color(0x2a0a55) }, bottom: { value: new THREE.Color(0x5b1170) },
  };
  const sky = new THREE.Mesh(new THREE.SphereGeometry(140, 32, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false, uniforms: skyUniforms,
    vertexShader: "varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }",
    fragmentShader: `uniform vec3 top; uniform vec3 mid; uniform vec3 bottom; varying vec3 vP;
      void main(){ float h = vP.y; vec3 c = h > 0.12 ? mix(mid, top, smoothstep(0.12, 0.75, h)) : mix(bottom, mid, smoothstep(-0.1, 0.12, h));
      gl_FragColor = vec4(c, 1.0); }`,
  }));
  scene.add(sky);
  const NIGHT = { top: new THREE.Color(0x07021f), mid: new THREE.Color(0x2a0a55), bottom: new THREE.Color(0x5b1170) };
  const DAWN = { top: new THREE.Color(0x3b1ea8), mid: new THREE.Color(0xff4fa8), bottom: new THREE.Color(0xffa24a) };

  const starCount = isSmall ? 700 : 1400;
  const starGeo = new THREE.BufferGeometry();
  const sp = [], ss = [], sph = [];
  const r1 = rng(7);
  for (let i = 0; i < starCount; i++) {
    const a = r1() * Math.PI * 2, y = 0.08 + Math.pow(r1(), 0.8) * 0.92, r = Math.sqrt(1 - y * y);
    sp.push(Math.cos(a) * r * 120, y * 120, Math.sin(a) * r * 120);
    ss.push(r1() < 0.06 ? 3 + r1() * 3 : 0.8 + r1() * 1.6);
    sph.push(r1() * 6.28);
  }
  starGeo.setAttribute("position", new THREE.Float32BufferAttribute(sp, 3));
  starGeo.setAttribute("size", new THREE.Float32BufferAttribute(ss, 1));
  starGeo.setAttribute("phase", new THREE.Float32BufferAttribute(sph, 1));
  const starUniforms = { time: { value: 0 }, opacity: { value: 1 }, pr: { value: renderer.getPixelRatio() } };
  const stars = new THREE.Points(starGeo, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending, uniforms: starUniforms,
    vertexShader: `attribute float size; attribute float phase; uniform float time; uniform float pr; varying float vT;
      void main(){ vT = 0.55 + 0.45 * sin(time * (1.5 + phase * 0.4) + phase * 10.0);
      gl_PointSize = size * pr * (0.7 + 0.5 * vT) * 1.6; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: `uniform float opacity; varying float vT;
      void main(){ vec2 d = gl_PointCoord - 0.5; float r = length(d);
      float core = smoothstep(0.5, 0.0, r); float cross = max(0.0, 1.0 - abs(d.x) * 14.0) * max(0.0, 1.0 - abs(d.y) * 2.2)
        + max(0.0, 1.0 - abs(d.y) * 14.0) * max(0.0, 1.0 - abs(d.x) * 2.2);
      float a = (pow(core, 3.0) + cross * 0.35 * vT) * opacity * vT;
      gl_FragColor = vec4(mix(vec3(1.0, 0.95, 0.75), vec3(0.75, 0.9, 1.0), vT), a); }`,
  }));
  scene.add(stars);

  const glowTex = canvasTexture(128, 128, (g, w) => {
    const gr = g.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2);
    gr.addColorStop(0, "rgba(255,255,255,1)"); gr.addColorStop(0.25, "rgba(255,255,255,0.45)"); gr.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = gr; g.fillRect(0, 0, w, w);
  });
  const moon = new THREE.Group();
  moon.add(new THREE.Mesh(new THREE.SphereGeometry(2.2, 32, 16), new THREE.MeshBasicMaterial({ color: 0xfff6d8, fog: false })));
  const moonHalo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0xb9a4ff, transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending }));
  moonHalo.scale.setScalar(16);
  moon.add(moonHalo);
  moon.position.set(-38, 34, -70);
  scene.add(moon);
  const sunBall = new THREE.Group();
  sunBall.add(new THREE.Mesh(new THREE.SphereGeometry(4, 32, 16), new THREE.MeshBasicMaterial({ color: 0xffd27a, fog: false })));
  const sunHalo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0xff7a2a, transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending }));
  sunHalo.scale.setScalar(34);
  sunBall.add(sunHalo);
  scene.add(sunBall);

  // ---------- lights ----------
  const hemi = new THREE.HemisphereLight(0x8f7bff, 0x2b1640, 0.9);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xbfc8ff, 1.0);
  sun.castShadow = true;
  sun.shadow.mapSize.set(isSmall ? 1024 : 2048, isSmall ? 1024 : 2048);
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.03;
  sun.shadow.radius = 4;
  Object.assign(sun.shadow.camera, { left: -16, right: 16, top: 16, bottom: -16, near: 1, far: 80 });
  scene.add(sun, sun.target);
  const MOON_COL = new THREE.Color(0xa8b4ff), SUN_COL = new THREE.Color(0xffc58a);
  const NIGHT_GRASS = new THREE.Color(0x5a6a9a), DAY_GRASS = new THREE.Color(0xffffff);
  const lamp = new THREE.PointLight(0xffb066, 0, 7, 1.6);
  lamp.position.set(0.6, 2.45, 0.5);
  world.add(lamp);
  const kitchenGlow = new THREE.PointLight(0xffd9a0, 0, 4, 2);
  kitchenGlow.position.set(-1.55, 1.9, -1.2);
  world.add(kitchenGlow);

  // ---------- garden ----------
  const grassTex = canvasTexture(512, 512, (g, w, h) => {
    g.fillStyle = "#5fbf2a"; g.fillRect(0, 0, w, h);
    const r = rng(3);
    for (let i = 0; i < 2600; i++) {
      const v = r();
      g.fillStyle = v < 0.5 ? `rgba(40,120,20,${0.25 + r() * 0.3})` : `rgba(198,255,0,${0.12 + r() * 0.25})`;
      const x = r() * w, y = r() * h, s = 2 + r() * 7;
      g.beginPath(); g.ellipse(x, y, s, s * 0.6, r() * 3, 0, 7); g.fill();
    }
  }, [14, 14]);
  const ground = new THREE.Mesh(new THREE.CircleGeometry(70, 64), std(0xffffff, { map: grassTex, roughness: 1 }));
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  world.add(ground);

  const DOOR_X = -1.6;
  // stone path from the gate to the door
  for (let i = 0, z = 3.0; z < 10.6; i++, z += 0.78) {
    place("pathStone", { x: DOOR_X + Math.sin(i * 1.7) * 0.06, z, rot: (i % 2) * Math.PI + Math.sin(i) * 0.08, s: 1.35, cast: false });
  }
  place("doormat", { x: DOOR_X, z: 2.85, y: 0.01, rot: 0, s: FURN, cast: false });
  // fence with a gate
  for (let x = -9.5; x <= 7.5; x += 1.3) {
    if (Math.abs(x - DOOR_X) < 0.8) continue;
    place("fence", { x, z: 11.1, s: 1.3 });
  }
  const gate = place("gate", { x: DOOR_X, z: 11.1, s: 1.3, parent: world });

  // trees (hand placed so they frame the house, not hide it)
  const TREES = [
    ["treeA", -7.5, -3.5, 3.4], ["pineA", -9.5, 1.5, 3.2], ["treeB", -6.8, 5.5, 3.0], ["treeD", 7.2, -4.2, 3.2],
    ["pineB", 9.5, 0.5, 3.6], ["treeTall", 7.4, 5.2, 2.8], ["treeA", -3.5, -8.5, 3.8], ["treeC", 3.5, -8.0, 3.4],
    ["pineA", 0.5, -11, 4.2], ["treeB", -11.5, -6, 3.6], ["pineB", 12, -6.5, 3.8], ["treeD", -13, 6.5, 3.4],
    ["treeA", 14, 7, 3.2], ["pineA", -16, -1, 4.4], ["treeC", 16.5, 1.5, 3.8], ["treeTall", -5, 14.5, 3],
    ["pineB", -10, 12.5, 3.6], ["treeB", 13, 12.5, 3.2], ["pineA", 20, -12, 5], ["pineB", -20, -12, 5], ["treeA", 0, -18, 5],
  ];
  const r2 = rng(11);
  for (const [name, x, z, s] of TREES) place(name, { x, z, s, rot: r2() * 6.28 });
  // bushes, flowers, grass and stones, scattered but kept off the house, the path and the camera's view
  const SMALL = [["bush", 1.6], ["bushBig", 1.5], ["bushDetail", 1.6], ["bushSmall", 1.6], ["grass", 1.6], ["grassBig", 1.5],
    ["leafs", 1.6], ["flowerP", 1.8], ["flowerR", 1.8], ["flowerY", 1.8], ["flowerY2", 1.8], ["rockA", 1.6], ["rockC", 1.6], ["mushroom", 1.8]];
  for (let i = 0; i < (isSmall ? 70 : 140); i++) {
    const a = r2() * Math.PI * 2, d = 3.6 + Math.pow(r2(), 0.7) * 16;
    const x = Math.cos(a) * d, z = Math.sin(a) * d;
    if (Math.abs(x) < 3.8 && Math.abs(z) < 3.4) continue;                 // house
    if (Math.abs(x - DOOR_X) < 1.1 && z > 2 && z < 12) continue;           // path
    const [name, s] = SMALL[Math.floor(r2() * SMALL.length)];
    place(name, { x, z, s: s * (0.8 + r2() * 0.5), rot: r2() * 6.28, cast: false });
  }
  // flower beds along the path
  for (let z = 4; z < 10.5; z += 0.9) {
    place(["flowerP", "flowerR", "flowerY", "flowerY2"][Math.floor(r2() * 4)], { x: DOOR_X - 1.0 - r2() * 0.3, z: z + r2() * 0.3, s: 1.7 });
    place(["flowerP", "flowerR", "flowerY", "grass"][Math.floor(r2() * 4)], { x: DOOR_X + 1.0 + r2() * 0.3, z: z + r2() * 0.3, s: 1.7 });
  }
  place("stoneBig", { x: 4.6, z: 4.2, s: 1.6, rot: 1 });
  place("log", { x: -5.2, z: 3.2, s: 1.8, rot: 0.6 });

  // ---------- the house ----------
  const woodTex = canvasTexture(512, 512, (g, w, h) => {
    const r = rng(5);
    for (let i = 0; i < 8; i++) {
      const y = (i * h) / 8;
      g.fillStyle = `hsl(${24 + r() * 8}, ${55 + r() * 10}%, ${42 + r() * 10}%)`;
      g.fillRect(0, y, w, h / 8);
      g.strokeStyle = "rgba(40,15,0,0.25)";
      for (let k = 0; k < 6; k++) { g.beginPath(); g.moveTo(0, y + r() * h / 8); g.bezierCurveTo(w / 3, y + r() * h / 8, w / 1.5, y + r() * h / 8, w, y + r() * h / 8); g.stroke(); }
      g.fillStyle = "rgba(30,10,0,0.55)"; g.fillRect(0, y, w, 3);
      g.fillRect(r() * w, y, 3, h / 8);
    }
  }, [2, 2]);
  box(6, 0.2, 5, std(0xffffff, { map: woodTex, roughness: 0.6 }), 0, 0, 0);
  const wallPink = std(C.pink, { roughness: 0.9 }), wallCyan = std(C.cyan, { roughness: 0.9 }), trim = std(C.paper, { roughness: 0.6 });
  box(6, 3, 0.2, wallPink, 0, 1.6, -2.5);
  box(0.2, 3, 5, wallCyan, -3, 1.6, 0);
  box(0.2, 3, 5, wallCyan, 3, 1.6, 0);
  // baseboards and a little shelf
  box(5.8, 0.12, 0.04, trim, 0, 0.16, -2.39);
  box(0.04, 0.12, 4.8, trim, -2.89, 0.16, 0);
  box(0.04, 0.12, 4.8, trim, 2.89, 0.16, 0);
  // windows: they glow at night
  const windowMat = new THREE.MeshStandardMaterial({ color: 0x1a1030, emissive: 0xffc861, emissiveIntensity: 2.2, roughness: 0.2 });
  function windowOn(x, y, z, w, h, side) {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    if (side) g.rotation.y = Math.PI / 2;
    box(w, h, 0.26, windowMat, 0, 0, 0, g).castShadow = false;
    box(w + 0.14, 0.08, 0.3, trim, 0, h / 2, 0, g);
    box(w + 0.14, 0.08, 0.36, trim, 0, -h / 2, 0.02, g);
    box(0.07, h, 0.3, trim, -w / 2, 0, 0, g);
    box(0.07, h, 0.3, trim, w / 2, 0, 0, g);
    box(0.05, h, 0.28, trim, 0, 0, 0, g);
    world.add(g);
    return g;
  }
  windowOn(3, 1.85, 0.7, 1.4, 1.0, true);
  windowOn(-3, 1.85, 0.4, 1.4, 1.0, true);
  // wall art: three frames with the palette colours
  [[1.7, C.blue], [2.3, C.lime], [1.95, C.orange]].forEach(([x, col], i) => {
    box(0.42, 0.42 + i * 0.1, 0.04, std(col, { roughness: 0.5 }), x + i * 0.12, 2.05 - i * 0.05 + (i === 2 ? -0.5 : 0), -2.38);
  });

  // front wall: has a door opening and fades away when we walk in
  const front = new THREE.Group();
  world.add(front);
  const frontMats = [];
  function frontMat(color, extra) { const m = std(color, { transparent: true, ...extra }); frontMats.push(m); return m; }
  const blueWall = frontMat(C.blue), frontTrim = frontMat(C.paper, { roughness: 0.6 });
  const frontGlass = frontMat(0x1a1030, { emissive: 0xffc861, emissiveIntensity: 2.2, roughness: 0.2 });
  box(0.9, 3, 0.2, blueWall, -2.55, 1.6, 2.5, front);
  box(4.1, 3, 0.2, blueWall, 0.95, 1.6, 2.5, front);
  box(1.0, 1.0, 0.2, blueWall, DOOR_X, 2.6, 2.5, front);
  for (const x of [0.25, 1.75]) {
    box(1.2, 0.9, 0.26, frontGlass, x, 1.9, 2.5, front).castShadow = false;
    box(1.32, 0.08, 0.32, frontTrim, x, 2.37, 2.5, front);
    box(1.32, 0.08, 0.38, frontTrim, x, 1.43, 2.52, front);
    box(0.05, 0.9, 0.3, frontTrim, x, 1.9, 2.5, front);
  }
  const doorPivot = new THREE.Group();
  doorPivot.position.set(DOOR_X - 0.5, 0.1, 2.5);
  front.add(doorPivot);
  const doorMat = frontMat(C.orange, { roughness: 0.55 });
  box(1.0, 2.0, 0.1, doorMat, 0.5, 1.0, 0, doorPivot);
  box(0.08, 0.08, 0.14, frontMat(C.yellow, { metalness: 0.8, roughness: 0.25 }), 0.86, 1.0, 0.06, doorPivot);
  box(0.6, 0.6, 0.11, frontMat(C.purple), 0.5, 1.45, 0.01, doorPivot);

  // roof: lifts off at the end so the camera can look down at the table
  const roof = new THREE.Group();
  world.add(roof);
  const roofMat = std(C.orange, { transparent: true, roughness: 0.7 });
  const roofMesh = new THREE.Mesh(new THREE.ConeGeometry(4.9, 2.4, 4), roofMat);
  roofMesh.position.y = 4.3;
  roofMesh.rotation.y = Math.PI / 4;
  roofMesh.scale.z = 0.85;
  roofMesh.castShadow = true;
  roof.add(roofMesh);
  const chimneyMat = std(C.brown, { transparent: true });
  box(0.6, 1.4, 0.6, chimneyMat, 1.7, 4.6, -0.9, roof);
  const ceilingMat = std(C.paper, { transparent: true, side: THREE.DoubleSide });
  box(6, 0.06, 5, ceilingMat, 0, 3.12, 0, roof).castShadow = false;

  // ---------- kitchen ----------
  const BACK = -2.4;
  const cabinetDepth = 0.45 * FURN;
  const COUNTER_TOP = FLOOR + 0.45 * FURN;
  for (const x of [-2.45, -1.55, -0.65]) {
    place("cabinet", { x, z: BACK + cabinetDepth / 2, y: FLOOR });
    place("upper", { x, z: BACK + 0.24, y: 1.75 });
  }
  const fridge = place("fridge", { x: 0.5, z: BACK + 0.45, y: FLOOR });
  const FRIDGE_TOP = FLOOR + fridge.userData.size.y;
  const MACHINE = new THREE.Vector3(-1.55, COUNTER_TOP, BACK + 0.42);
  const machine = place("machine", { x: MACHINE.x, z: MACHINE.z, y: COUNTER_TOP });
  place("toaster", { x: -2.5, z: BACK + 0.45, y: COUNTER_TOP });
  place("radio", { x: -0.6, z: BACK + 0.35, y: COUNTER_TOP, rot: 0.2 });
  place("plantSmall", { x: -0.95, z: BACK + 0.3, y: COUNTER_TOP });
  place("plant", { x: -2.5, z: 1.95, y: FLOOR });
  place("coatRack", { x: 2.6, z: 2.05, y: FLOOR });
  place("books", { x: 2.6, z: -2.1, y: FLOOR, rot: 0.4 });
  const machineSize = machine.userData.size;
  // the power light on the machine
  const powerLed = new THREE.Mesh(new THREE.SphereGeometry(0.025, 12, 8), new THREE.MeshBasicMaterial({ color: 0x33ff88, toneMapped: false }));
  powerLed.position.set(MACHINE.x + machineSize.x * 0.32, COUNTER_TOP + machineSize.y * 0.78, MACHINE.z + machineSize.z / 2 + 0.005);
  world.add(powerLed);

  // ---------- the coffee: mug, pour, crema, ripples, drops, steam ----------
  // the machine model comes with its own little mug: hide it and put our detailed mug in its place
  const builtInMug = machine.getObjectByName("mug");
  machine.updateMatrixWorld(true);
  const CUP = builtInMug ? builtInMug.getWorldPosition(new THREE.Vector3()) : new THREE.Vector3(MACHINE.x, COUNTER_TOP + 0.02, MACHINE.z + machineSize.z * 0.32);
  if (builtInMug) builtInMug.visible = false;
  const SPOUT_Y = COUNTER_TOP + machineSize.y * 0.62;
  const ceramic = new THREE.MeshPhysicalMaterial({ color: 0xfff7ee, roughness: 0.25, clearcoat: 1, clearcoatRoughness: 0.1 });
  function makeMug() {
    const g = new THREE.Group();
    const pts = [[0, 0], [0.052, 0], [0.058, 0.006], [0.062, 0.06], [0.064, 0.118], [0.058, 0.118], [0.056, 0.062], [0.05, 0.012], [0, 0.012]]
      .map(([x, y]) => new THREE.Vector2(x, y));
    const body = new THREE.Mesh(new THREE.LatheGeometry(pts, 40), ceramic);
    const handle = new THREE.Mesh(new THREE.TorusGeometry(0.03, 0.009, 10, 24, Math.PI * 1.25), ceramic);
    handle.position.set(0.066, 0.062, 0);
    handle.rotation.z = -Math.PI * 0.62;
    const stripe = new THREE.Mesh(new THREE.CylinderGeometry(0.0635, 0.0625, 0.018, 40, 1, true), std(C.pink, { roughness: 0.4 }));
    stripe.position.y = 0.092;
    g.add(body, handle, stripe);
    shadows(g);
    return g;
  }
  const cremaTex = canvasTexture(256, 256, (g, w) => {
    const c = w / 2;
    const gr = g.createRadialGradient(c, c, 0, c, c, c);
    gr.addColorStop(0, "#8a4a1c"); gr.addColorStop(0.55, "#c07a3a"); gr.addColorStop(0.85, "#d8a066"); gr.addColorStop(1, "#5a2a0c");
    g.fillStyle = gr; g.fillRect(0, 0, w, w);
    const r = rng(9);
    for (let i = 0; i < 900; i++) { // tiny bubbles
      const a = r() * 6.28, d = Math.sqrt(r()) * c * 0.95;
      g.fillStyle = `rgba(255,${220 + r() * 30},${170 + r() * 40},${0.12 + r() * 0.25})`;
      g.beginPath(); g.arc(c + Math.cos(a) * d, c + Math.sin(a) * d, 0.6 + r() * 2.2, 0, 7); g.fill();
    }
    g.strokeStyle = "rgba(255,230,190,0.35)"; g.lineWidth = 3;
    for (let k = 0; k < 4; k++) { g.beginPath(); for (let a = 0; a < 9; a += 0.05) { const d = a * 10 + k * 6; g.lineTo(c + Math.cos(a + k * 1.6) * d, c + Math.sin(a + k * 1.6) * d); } g.stroke(); }
  });
  const coffeeMat = new THREE.MeshPhysicalMaterial({ color: 0x2a1206, roughness: 0.15, clearcoat: 1, clearcoatRoughness: 0.05 });
  const cremaMat = new THREE.MeshPhysicalMaterial({ map: cremaTex, roughness: 0.45, clearcoat: 0.6, transparent: true });

  const counterMug = makeMug();
  counterMug.position.copy(CUP);
  world.add(counterMug);
  const liquid = new THREE.Group();
  liquid.position.set(CUP.x, CUP.y + 0.012, CUP.z);
  world.add(liquid);
  const liquidBody = new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.05, 1, 32), coffeeMat);
  liquidBody.position.y = 0.5;
  const liquidWrap = new THREE.Group();
  liquidWrap.add(liquidBody);
  liquid.add(liquidWrap);
  const crema = new THREE.Mesh(new THREE.CircleGeometry(0.0565, 40), cremaMat);
  crema.rotation.x = -Math.PI / 2;
  liquid.add(crema);

  // two thin streams from the spout, rebuilt every frame so they wobble
  const streamMat = new THREE.MeshPhysicalMaterial({ color: 0x6a3510, roughness: 0.05, clearcoat: 1, transparent: true, opacity: 0.92, emissive: 0x2a0e00 });
  const streams = [0, 1].map(() => { const m = new THREE.Mesh(new THREE.BufferGeometry(), streamMat); world.add(m); return m; });
  function buildStream(mesh, offsetX, top, bottom, strength, time) {
    const pts = [];
    for (let i = 0; i <= 12; i++) {
      const k = i / 12;
      const wob = Math.sin(time * 18 + k * 9 + offsetX * 80) * 0.0016 * k;
      pts.push(new THREE.Vector3(CUP.x + offsetX * (1 - k * 0.55) + wob, lerp(top, bottom, k), CUP.z + 0.004 + wob * 0.6));
    }
    mesh.geometry.dispose();
    const radius = 0.0022 * strength + 0.0004;
    mesh.geometry = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 24, radius, 8, false);
  }
  const ripples = [0, 1, 2].map(() => {
    const m = new THREE.Mesh(new THREE.RingGeometry(0.6, 1, 32), new THREE.MeshBasicMaterial({ color: 0xffe0b0, transparent: true, depthWrite: false }));
    m.rotation.x = -Math.PI / 2;
    world.add(m);
    return m;
  });
  const drops = Array.from({ length: 14 }, (_, i) => {
    const m = new THREE.Mesh(new THREE.SphereGeometry(0.0045, 8, 6), streamMat);
    m.userData = { a: (i / 14) * Math.PI * 2 + i * 0.3, v: 0.25 + (i % 5) * 0.06, off: (i * 0.137) % 1 };
    world.add(m);
    return m;
  });
  const steamTex = canvasTexture(128, 128, (g, w) => {
    const r = rng(21);
    for (let i = 0; i < 14; i++) {
      const x = w / 2 + (r() - 0.5) * w * 0.4, y = w / 2 + (r() - 0.5) * w * 0.4, rad = w * (0.15 + r() * 0.2);
      const gr = g.createRadialGradient(x, y, 0, x, y, rad);
      gr.addColorStop(0, "rgba(255,255,255,0.35)"); gr.addColorStop(1, "rgba(255,255,255,0)");
      g.fillStyle = gr; g.fillRect(0, 0, w, w);
    }
  });
  const steam = Array.from({ length: 16 }, (_, i) => {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: steamTex, transparent: true, depthWrite: false, opacity: 0 }));
    s.userData.off = i / 16;
    s.material.rotation = i;
    world.add(s);
    return s;
  });
  const handMug = makeMug();
  const handLiquid = new THREE.Mesh(new THREE.CircleGeometry(0.0565, 40), cremaMat);
  handLiquid.rotation.x = -Math.PI / 2;
  handLiquid.position.y = 0.1;
  handMug.add(handLiquid);
  world.add(handMug);
  const tableMug = makeMug();
  const tableLiquid = handLiquid.clone();
  tableMug.add(tableLiquid);
  world.add(tableMug);

  // ---------- dining area ----------
  const TABLE = new THREE.Vector3(0.6, FLOOR, 0.5);
  place("rug", { x: TABLE.x, z: TABLE.z, y: FLOOR + 0.002, cast: false, s: FURN * 1.05 });
  const table = place("table", { x: TABLE.x, z: TABLE.z, y: FLOOR });
  const TABLE_TOP = FLOOR + table.userData.size.y;
  tableMug.position.set(TABLE.x + 0.62, TABLE_TOP, TABLE.z + 0.05);
  // breakfast on the table
  const plateMat = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.3, clearcoat: 0.8 });
  const fruitCols = [C.orange, C.lime, C.pink, C.yellow];
  [[-0.05, 0.25], [0.95, 0.25], [-0.0, 0.75], [0.25, 0.5]].forEach(([dx, dz], i) => {
    const plate = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.11, 0.02, 32), plateMat);
    plate.position.set(TABLE.x - 0.6 + dx + 0.45, TABLE_TOP + 0.01, TABLE.z - 0.5 + dz);
    if (i === 3) { plate.scale.setScalar(1.5); }
    shadows(plate);
    world.add(plate);
    if (i === 3) for (let k = 0; k < 5; k++) {
      const fruit = new THREE.Mesh(new THREE.SphereGeometry(0.05, 16, 12), std(fruitCols[k % 4], { roughness: 0.4 }));
      fruit.position.set(plate.position.x + Math.cos(k * 1.3) * 0.09, TABLE_TOP + 0.06 + (k === 4 ? 0.05 : 0), plate.position.z + Math.sin(k * 1.3) * 0.09);
      shadows(fruit);
      world.add(fruit);
    }
  });
  // seats: [x, z, facing]
  const SEATS = {
    mom: [0.15, -0.2, 0], boy: [1.05, -0.2, 0], girl: [-0.55, 0.5, Math.PI / 2], dad: [1.75, 0.5, -Math.PI / 2],
  };
  const CHAIR_TURN = 0;   // the chair model already faces +z
  for (const [x, z, rot] of Object.values(SEATS)) place("chair", { x, z, y: FLOOR, rot: rot + CHAIR_TURN });
  // lamp above the table hangs from the roof, so it flies away with it
  place("lamp", { x: TABLE.x, z: TABLE.z, y: 3.09 - 0.23 * FURN, parent: roof });
  const bulbGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0xffb066, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  bulbGlow.position.set(TABLE.x, 2.75, TABLE.z);
  bulbGlow.scale.setScalar(1.2);
  roof.add(bulbGlow);

  // ---------- characters ----------
  const CLIPS = ["idle", "walk", "sit", "interact-right", "holding-right", "emote-yes", "emote-no", "pick-up"];
  function character(name, scale) {
    const gltf = models[name];
    const inner = gltf.scene;
    inner.scale.setScalar(scale);
    const group = new THREE.Group();
    group.add(shadows(inner));
    world.add(group);
    const mixer = new THREE.AnimationMixer(inner);
    const acts = {};
    for (const clip of gltf.animations) {
      if (!CLIPS.includes(clip.name) && name !== "cat" && name !== "dog") continue;
      const a = mixer.clipAction(clip);
      a.play();
      a.paused = true;
      a.setEffectiveWeight(0);
      acts[clip.name] = a;
    }
    const bones = {};
    inner.traverse((o) => {
      if (o.isBone || o.type === "Object3D" || o.type === "Group") bones[o.name] = o;
      if (o.isMesh) o.frustumCulled = false;   // animated meshes move outside their bind-pose box
    });
    // bones we turn by hand after the animation (head, legs). The mixer only writes a bone when its
    // value changes, so we put back what it wrote last time before every update: tweaks never pile up.
    const tweakable = ["head", "leg-left", "leg-right"].map((n) => bones[n]).filter(Boolean);
    const saved = tweakable.map((b) => b.quaternion.clone());
    // pose([[clip, time, weight], ...]) sets the animation exactly; time is in seconds
    function pose(list) {
      for (const a of Object.values(acts)) a.setEffectiveWeight(0);
      tweakable.forEach((b, i) => b.quaternion.copy(saved[i]));
      for (const [clip, time, w = 1, loop = true] of list) {
        const a = acts[clip];
        if (!a) continue;
        const d = a.getClip().duration;
        a.time = loop ? ((time % d) + d) % d : Math.min(Math.max(time, 0), d - 0.001);
        a.setEffectiveWeight(w);
      }
      mixer.update(0);
      tweakable.forEach((b, i) => saved[i].copy(b.quaternion));
    }
    const duration = (clip) => (acts[clip] ? acts[clip].getClip().duration : 1);
    return { group, inner, pose, duration, bones, scale };
  }
  const ADULT = 1.9, KID = 1.4;
  const dad = character("dad", ADULT);
  const mom = character("mom", ADULT * 0.96);
  const boy = character("boy", KID);
  const girl = character("girl", KID * 0.95);
  const cat = character("cat", 0.21);
  const dog = character("dog", 0.33);
  const SIT_DROP = 0.09;  // the sit animation lowers the body: lift it so it rests on the cushion
  const SIT_FORWARD = 0.07; // and slide it to the front of the seat so the legs hang down
  const LEG_DANGLE = 0.5;   // bend the legs down from straight-out
  const SEAT_H = FLOOR + 0.24 * FURN;   // top of the chair cushion
  function seat(person, [x, z, rot]) {
    person.group.position.set(x + Math.sin(rot) * SIT_FORWARD, SEAT_H + SIT_DROP, z + Math.cos(rot) * SIT_FORWARD);
    person.group.rotation.y = rot;
  }
  seat(mom, SEATS.mom); seat(boy, SEATS.boy); seat(girl, SEATS.girl);

  // dad's way: gate -> path -> door -> coffee machine, then machine -> his chair
  const AT_MACHINE = new THREE.Vector3(MACHINE.x + 0.34, FLOOR, -0.98);
  const pathIn = new THREE.CatmullRomCurve3([
    new THREE.Vector3(DOOR_X, 0, 12.2), new THREE.Vector3(DOOR_X, 0, 10.6), new THREE.Vector3(DOOR_X + 0.05, 0, 6.5),
    new THREE.Vector3(DOOR_X, 0, 3.4), new THREE.Vector3(DOOR_X, FLOOR, 2.0), new THREE.Vector3(-1.75, FLOOR, 0.6),
    new THREE.Vector3(-1.65, FLOOR, -0.4), AT_MACHINE,
  ]);
  const pathTable = new THREE.CatmullRomCurve3([
    AT_MACHINE, new THREE.Vector3(-1.0, FLOOR, -0.95), new THREE.Vector3(0.6, FLOOR, -1.0),
    new THREE.Vector3(1.75, FLOOR, -0.85), new THREE.Vector3(2.35, FLOOR, -0.2), new THREE.Vector3(2.3, FLOOR, 0.5),
  ]);
  const lenIn = pathIn.getLength(), lenTable = pathTable.getLength();
  const STRIDE = 0.95;   // metres per walk cycle
  const T = {             // the timeline, in scroll progress
    walkIn: [0.035, 0.225], press: [0.255, 0.3], pour: [0.3, 0.41], take: [0.415, 0.445],
    walkTable: [0.45, 0.6], sit: [0.6, 0.65], talk: [0.63, 0.82],
  };
  const yawOf = (v) => Math.atan2(v.x, v.z);
  // where dad is at progress q (used for dad and, a bit later, for the dog)
  const tmpV = new THREE.Vector3(), tmpV2 = new THREE.Vector3();
  function dadState(q, out = {}) {
    const wIn = clamp01((q - T.walkIn[0]) / (T.walkIn[1] - T.walkIn[0]));
    const wTable = clamp01((q - T.walkTable[0]) / (T.walkTable[1] - T.walkTable[0]));
    if (q < T.walkTable[0]) {
      out.pos = (out.pos || new THREE.Vector3()).copy(pathIn.getPointAt(wIn));
      out.yaw = wIn < 1 ? yawOf(pathIn.getTangentAt(Math.min(wIn, 0.999))) : lerpAngle(yawOf(pathIn.getTangentAt(1)), Math.PI, smooth(T.walkIn[1], T.walkIn[1] + 0.02, q));
      out.dist = wIn * lenIn;
      out.moving = wIn > 0 && wIn < 1;
    } else {
      out.pos = (out.pos || new THREE.Vector3()).copy(pathTable.getPointAt(wTable));
      out.yaw = wTable < 1 ? yawOf(pathTable.getTangentAt(Math.min(wTable, 0.999))) : SEATS.dad[2];
      out.dist = lenIn + wTable * lenTable;
      out.moving = wTable > 0 && wTable < 1;
      if (wTable <= 0) out.yaw = lerpAngle(Math.PI, yawOf(pathTable.getTangentAt(0)), smooth(T.walkTable[0] - 0.006, T.walkTable[0] + 0.01, q));
    }
    return out;
  }
  const dadNow = {}, dogLead = {};
  const DOG_REST = new THREE.Vector3(2.45, FLOOR, 1.25);
  // the cat lives on top of the fridge: her bowl and a ball of yarn are up there too
  const CAT_SPOT = new THREE.Vector3(0.3, FRIDGE_TOP, -2.05);
  const bowl = new THREE.Group();
  const bowlBody = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.065, 0.05, 24), std(C.purple, { roughness: 0.35 }));
  bowlBody.position.y = 0.025;
  const food = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.01, 24), std(0x8a4a1c, { roughness: 0.9 }));
  food.position.y = 0.045;
  bowl.add(bowlBody, food);
  bowl.position.set(CAT_SPOT.x, FRIDGE_TOP, CAT_SPOT.z + 0.32);
  world.add(shadows(bowl));
  const yarn = new THREE.Group();
  const yarnMat = std(C.pink, { roughness: 0.95 });
  yarn.add(new THREE.Mesh(new THREE.SphereGeometry(0.06, 16, 12), yarnMat));
  for (let i = 0; i < 4; i++) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.06, 0.006, 6, 24), std(0xff66cc, { roughness: 0.95 }));
    ring.rotation.set(i * 0.8, i * 1.3, 0);
    yarn.add(ring);
  }
  const thread = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, -0.04, 0.05), new THREE.Vector3(0.05, -0.06, 0.12), new THREE.Vector3(-0.02, -0.06, 0.2), new THREE.Vector3(0.04, -0.06, 0.26),
  ]), 20, 0.005, 6), yarnMat);
  yarn.add(thread);
  yarn.position.set(0.8, FRIDGE_TOP + 0.06, -1.95);
  world.add(shadows(yarn));

  // the dog's own bed next to dad's chair
  const dogBed = new THREE.Group();
  const bedBase = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.42, 0.06, 32), std(C.orange, { roughness: 0.9 }));
  bedBase.position.y = 0.03;
  const bedRim = new THREE.Mesh(new THREE.TorusGeometry(0.38, 0.08, 12, 32), std(C.blue, { roughness: 0.9 }));
  bedRim.rotation.x = Math.PI / 2;
  bedRim.position.y = 0.09;
  const bedPillow = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.05, 32), std(C.yellow, { roughness: 1 }));
  bedPillow.position.y = 0.08;
  dogBed.add(bedBase, bedRim, bedPillow);
  dogBed.position.copy(DOG_REST);
  world.add(shadows(dogBed));

  // ---------- floating cards with real numbers from the database ----------
  function cardTexture(title, value, bg) {
    return canvasTexture(512, 300, (g) => {
      g.fillStyle = "#111"; g.beginPath(); g.roundRect(14, 14, 490, 278, 36); g.fill();
      g.fillStyle = bg; g.beginPath(); g.roundRect(4, 4, 486, 274, 32); g.fill();
      g.lineWidth = 8; g.strokeStyle = "#111"; g.stroke();
      g.fillStyle = "#111";
      g.font = 'bold 46px "Comic Neue", "Comic Sans MS", sans-serif';
      g.fillText(title, 32, 82);
      let size = 64;
      g.font = `${size}px "Rubik Mono One", "Arial Black", sans-serif`;
      while (g.measureText(value).width > 440 && size > 24) { size -= 4; g.font = `${size}px "Rubik Mono One", "Arial Black", sans-serif`; }
      g.fillText(value, 32, 200);
    });
  }
  const cards = [];
  function makeCards() {
    const specs = [
      ["Chores", `${stats.open_tasks} open`, "#fff200", [-0.75, 2.3, 0.75]],
      ["Spent", stats.spent, "#00ffd5", [0.6, 2.7, 0.45]],
      ["Shopping", `${stats.to_buy} to buy`, "#c6ff00", [1.95, 2.3, 0.75]],
    ];
    for (const [title, value, bg, target] of specs) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(1.25, 0.73),
        new THREE.MeshBasicMaterial({ map: cardTexture(title, value, bg), transparent: true, toneMapped: false }));
      m.userData.target = new THREE.Vector3(...target);
      m.visible = false;
      world.add(m);
      cards.push(m);
    }
  }
  (document.fonts ? document.fonts.ready : Promise.resolve()).then(makeCards);

  // ---------- camera path: [p, position, look-at] ----------
  const CUPV = CUP.clone();
  const KEYS = [
    [0.00, [11, 6.5, 17], [0, 1.6, 2]],
    [0.06, [6.5, 3.4, 15.5], [-1.4, 1.0, 8.5]],
    [0.13, [2.6, 2.4, 9.5], [-1.6, 1.1, 4.2]],
    [0.19, [0.4, 2.2, 5.2], [-1.6, 1.2, 1.2]],
    [0.25, [-2.35, 2.25, 0.9], [-1.4, 1.2, -1.6]],
    [0.285, [-2.15, 1.95, -0.55], [CUPV.x, CUPV.y + 0.1, CUPV.z]],
    [0.31, [CUPV.x - 0.34, CUPV.y + 0.4, CUPV.z + 0.46], [CUPV.x + 0.02, CUPV.y + 0.07, CUPV.z]],
    [0.405, [CUPV.x - 0.24, CUPV.y + 0.32, CUPV.z + 0.34], [CUPV.x + 0.01, CUPV.y + 0.06, CUPV.z]],
    [0.44, [0.25, 1.85, -1.15], [-1.35, 0.95, -1.45]],
    [0.47, [-1.0, 2.5, 1.8], [-0.5, 0.9, -1.0]],
    [0.56, [-0.2, 2.9, 3.4], [1.2, 0.8, -0.6]],
    [0.64, [0.6, 2.4, 4.3], [1.2, 1.0, 0.2]],
    [0.75, [0.6, 2.2, 3.9], [0.6, 1.0, 0.3]],
    [0.87, [0.6, 6.0, 3.6], [0.6, 1.5, 0.4]],
    [1.00, [0.6, 7.4, 2.7], [0.6, 1.9, 0.4]],
  ].map(([p, pos, look]) => ({ p, pos: new THREE.Vector3(...pos), look: new THREE.Vector3(...look) }));
  const camPos = new THREE.Vector3(), camLook = new THREE.Vector3();
  function cameraAt(p) {
    let i = 0;
    while (i < KEYS.length - 2 && p > KEYS[i + 1].p) i++;
    const a = KEYS[i], b = KEYS[i + 1];
    const t = smooth(a.p, b.p, p);
    camPos.lerpVectors(a.pos, b.pos, t);
    camLook.lerpVectors(a.look, b.look, t);
  }

  // ---------- post-processing: a soft bloom makes windows, stars and the lamp glow ----------
  let composer = null;
  if (!isSmall) {
    composer = new EffectComposer(renderer);
    composer.addPass(new RenderPass(scene, camera));
    composer.addPass(new UnrealBloomPass(new THREE.Vector2(512, 512), 0.4, 0.5, 0.9));
    composer.addPass(new OutputPass());
  }

  // ---------- input: scroll, mouse parallax, drag to spin ----------
  let target = 0, p = 0, camOverride = null;
  const pointer = { x: 0, y: 0, sx: 0, sy: 0 };
  let dragAngle = 0, dragging = false, lastX = 0, spin = 0;
  const params = new URLSearchParams(location.search);
  const debugP = params.has("p") ? parseFloat(params.get("p")) : null;

  function readScroll() {
    const total = story.offsetHeight - window.innerHeight;
    target = total > 0 ? clamp01(-story.getBoundingClientRect().top / total) : 0;
    if (debugP !== null) target = debugP;
  }
  window.addEventListener("scroll", readScroll, { passive: true });
  window.addEventListener("pointermove", (e) => {
    pointer.x = (e.clientX / window.innerWidth) * 2 - 1;
    pointer.y = (e.clientY / window.innerHeight) * 2 - 1;
    if (dragging) { dragAngle += (e.clientX - lastX) * 0.01; lastX = e.clientX; }
  });
  canvas.addEventListener("pointerdown", (e) => { dragging = true; lastX = e.clientX; });
  window.addEventListener("pointerup", () => { dragging = false; });
  window.addEventListener("pointercancel", () => { dragging = false; });

  function resize() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    renderer.setSize(w, h, false);
    if (composer) composer.setSize(w, h);
    camera.aspect = w / h;
    camera.fov = w / h < 0.8 ? 62 : 45;   // phones in portrait see a wider angle
    camera.updateProjectionMatrix();
  }
  window.addEventListener("resize", resize);

  // Pause rendering while the story is off screen
  let onScreen = true;
  new IntersectionObserver(([entry]) => { onScreen = entry.isIntersecting; }).observe(story);

  // ---------- the story, as a function of p ----------
  const tmp = new THREE.Vector3();
  // where the right hand is: just in front of and below the right arm bone, in the character's own space
  function handPosition(person, out) {
    const arm = person.bones["arm-right"];
    person.group.updateMatrixWorld(true);
    if (!arm) return out.copy(person.group.position);
    arm.getWorldPosition(out);
    person.group.worldToLocal(out);
    out.y -= 0.2;
    out.z += 0.2;
    return person.group.localToWorld(out);
  }

  function dangle(person, amount) {
    for (const n of ["leg-left", "leg-right"]) if (person.bones[n]) person.bones[n].rotateX(LEG_DANGLE * amount);
  }

  function update(p, time) {
    // sky: night -> sunrise
    const dawn = smooth(0.04, 0.36, p);
    for (const k of ["top", "mid", "bottom"]) skyUniforms[k].value.lerpColors(NIGHT[k], DAWN[k], dawn);
    scene.fog.color.copy(skyUniforms.bottom.value).lerp(skyUniforms.mid.value, 0.5);
    starUniforms.time.value = time;
    starUniforms.pr.value = pixelRatio;
    starUniforms.opacity.value = 1 - smooth(0.06, 0.3, p);
    moon.position.y = lerp(34, 10, smooth(0.05, 0.4, p));
    moon.visible = p < 0.45;
    sunBall.position.set(40, lerp(-10, 22, smooth(0.08, 0.5, p)), -75);
    const sunUp = smooth(0.1, 0.4, p);
    sun.color.lerpColors(MOON_COL, SUN_COL, sunUp);
    sun.intensity = lerp(0.9, 2.6, sunUp);
    sun.position.set(lerp(-14, 16, sunUp), lerp(18, 14, sunUp), lerp(-10, 9, sunUp));
    hemi.intensity = lerp(0.55, 1.0, sunUp);
    hemi.color.setHSL(lerp(0.71, 0.08, sunUp), 0.8, lerp(0.6, 0.75, sunUp));
    scene.environmentIntensity = lerp(0.18, 0.35, sunUp);
    ground.material.color.lerpColors(NIGHT_GRASS, DAY_GRASS, sunUp);
    windowMat.emissiveIntensity = frontGlass.emissiveIntensity = lerp(2.4, 0.15, smooth(0.15, 0.45, p));
    lamp.intensity = lerp(0.4, 3.2, smooth(0.55, 0.7, p));
    bulbGlow.material.opacity = lerp(0.25, 0.9, smooth(0.55, 0.7, p));
    kitchenGlow.intensity = smooth(0.2, 0.26, p) * 0.7 * (1 - smooth(0.5, 0.6, p));

    // the house turns slowly at the start (or with a drag) and settles when scrolling starts
    const free = 1 - smooth(0.0, 0.06, p);
    if (!dragging) spin += 0.003;
    world.rotation.y = free * (Math.sin(spin) * 0.5 + dragAngle);

    // gate and door open for dad, front wall fades as we follow him in, roof flies off at the end
    gate.rotation.y = 0;
    gate.children[0].rotation.y = -1.4 * (smooth(0.03, 0.05, p) - smooth(0.08, 0.1, p));
    doorPivot.rotation.y = -1.5 * smooth(0.15, 0.17, p);
    const frontOpacity = 1 - smooth(0.17, 0.215, p);
    frontMats.forEach((m) => { m.opacity = frontOpacity; m.depthWrite = frontOpacity > 0.95; });
    front.visible = frontOpacity > 0.01;
    const lift = smooth(0.76, 0.88, p);
    roof.position.y = lift * 9;
    roof.rotation.z = lift * 0.5;
    roofMat.opacity = chimneyMat.opacity = ceilingMat.opacity = 1 - smooth(0.8, 0.88, p);
    roof.visible = lift < 0.99;
    ceilingMat.visible = p > 0.2;   // ceiling only matters once we are inside

    // ----- dad -----
    dadState(p, dadNow);
    const sitting = smooth(T.sit[0], T.sit[1], p);
    const seatPos = tmp.set(SEATS.dad[0] + Math.sin(SEATS.dad[2]) * SIT_FORWARD, SEAT_H + SIT_DROP, SEATS.dad[1] + Math.cos(SEATS.dad[2]) * SIT_FORWARD);
    dad.group.position.copy(dadNow.pos).lerp(seatPos, sitting);
    dad.group.rotation.y = sitting > 0 ? lerpAngle(dadNow.yaw, SEATS.dad[2], sitting) : dadNow.yaw;
    const walkTime = (dadNow.dist / STRIDE) * dad.duration("walk");
    const press = smooth(T.press[0], T.press[1], p);
    const take = smooth(T.take[0], T.take[1], p);
    const talk = smooth(T.talk[0], T.talk[0] + 0.04, p);
    if (sitting > 0) {
      dad.pose([["sit", 0, sitting], [dadNow.moving ? "walk" : "idle", dadNow.moving ? walkTime : time, 1 - sitting]]);
    } else if (dadNow.moving) {
      const carrying = p > T.walkTable[0];
      dad.pose([["walk", walkTime, carrying ? 0.7 : 1], ["holding-right", time, carrying ? 0.3 : 0]]);
    } else if (p > T.press[0] - 0.01 && p < T.press[1] + 0.01) {
      dad.pose([["interact-right", press * dad.duration("interact-right"), 1, false]]);
    } else if (p > T.take[0] - 0.01 && p < T.walkTable[0]) {
      dad.pose([["interact-right", take * dad.duration("interact-right") * 0.5, 1 - take, false], ["holding-right", time, take]]);
    } else {
      dad.pose([["idle", time]]);
    }

    // ----- the family at the table -----
    [mom, boy, girl].forEach((person, i) => {
      person.pose([["sit", 0]]);
      dangle(person, 1);
      const head = person.bones.head;
      if (head) head.rotateY(Math.sin(time * 0.7 + i * 2) * 0.25 * (0.3 + talk * 0.7));
    });
    dangle(dad, sitting);
    if (sitting >= 1) {
      const head = dad.bones.head;
      if (head) head.rotateY(Math.sin(time * 0.8) * 0.22 * talk);
    }

    // ----- coffee -----
    const pouring = smooth(T.pour[0], T.pour[0] + 0.01, p) * (1 - smooth(T.pour[1] - 0.01, T.pour[1], p));
    const fill = smooth(T.pour[0] + 0.005, T.pour[1], p);
    const holding = p >= T.take[0];
    counterMug.visible = liquid.visible = !holding;
    liquidWrap.scale.y = Math.max(0.0005, fill * 0.098);
    crema.position.y = Math.max(0.0005, fill * 0.098) + 0.0005;
    crema.material.opacity = smooth(0.0, 0.15, fill);
    crema.rotation.z = fill * 3 + time * 0.1 * pouring;
    crema.scale.setScalar(0.9 + 0.1 * fill);
    const surfaceY = CUP.y + 0.012 + fill * 0.098;
    streams.forEach((m, i) => {
      m.visible = pouring > 0.01;
      if (m.visible) buildStream(m, (i ? 1 : -1) * 0.012, SPOUT_Y, surfaceY, pouring, time);
    });
    ripples.forEach((r, i) => {
      const k = (time * 1.6 + i / 3) % 1;
      r.visible = pouring > 0.01 && fill > 0.05;
      r.position.set(CUP.x, surfaceY + 0.001, CUP.z + 0.004);
      r.scale.setScalar(0.006 + k * 0.045);
      r.material.opacity = (1 - k) * 0.35 * pouring;
    });
    drops.forEach((d) => {
      const { a, v, off } = d.userData;
      const k = (time * 2.2 + off) % 1;
      d.visible = pouring > 0.2 && fill > 0.03;
      d.position.set(CUP.x + Math.cos(a) * v * 0.06 * k, surfaceY + v * 0.12 * k - 0.35 * k * k, CUP.z + Math.sin(a) * v * 0.06 * k);
      d.scale.setScalar((1 - k) * pouring);
    });
    // the mug travels: counter -> hand -> table
    handMug.visible = holding;
    tableMug.visible = false;
    if (holding) {
      handPosition(dad, handMug.position);
      if (take < 1) handMug.position.lerpVectors(CUP, handMug.position, take);
      if (sitting > 0) handMug.position.lerp(tableMug.position, smooth(0.3, 1, sitting));
      handMug.rotation.y = lerpAngle(0, dad.group.rotation.y + Math.PI / 2, take);
    }
    const steamFrom = holding ? handMug.position : CUP;
    const steamOn = smooth(T.pour[0] + 0.03, T.pour[0] + 0.07, p) * (1 - smooth(0.74, 0.8, p));
    steam.forEach((s, i) => {
      const k = (time * 0.32 + s.userData.off) % 1;
      s.position.set(steamFrom.x + Math.sin(k * 5 + i) * 0.03 * k, steamFrom.y + 0.11 + k * 0.45, steamFrom.z + Math.cos(k * 4 + i) * 0.03 * k);
      s.scale.setScalar(0.06 + k * 0.22);
      s.material.opacity = Math.sin(k * Math.PI) * 0.55 * steamOn;
      s.material.rotation += 0.004;
      s.visible = s.material.opacity > 0.01;
    });
    powerLed.material.color.setHex(pouring > 0.01 || (p > T.press[0] + 0.02 && p < T.pour[1]) ? 0xff3366 : 0x33ff88);

    // ----- the dog follows dad, then lies down by his chair -----
    dadState(p - 0.018, dogLead);
    const side = tmpV.set(Math.cos(dogLead.yaw), 0, -Math.sin(dogLead.yaw)).multiplyScalar(0.42);
    const settle = smooth(T.sit[0], T.sit[1] + 0.02, p);
    dog.group.position.copy(dogLead.pos).add(side).lerp(DOG_REST, settle);
    dog.group.position.y = Math.max(dog.group.position.y, dogLead.pos.y) + 0.1 * smooth(0.6, 1, settle);   // steps onto the bed
    dog.group.rotation.y = settle > 0 ? lerpAngle(dogLead.yaw, -Math.PI / 2 - 0.6, settle) : dogLead.yaw;
    dog.inner.rotation.x = -0.32 * smooth(0.7, 1, settle);   // sits down: front up, back down
    const dogWalk = (dogLead.dist / 0.55) * dog.duration("walk");
    if (dogLead.moving && settle < 0.8) dog.pose([["walk", dogWalk]]);
    else dog.pose([["idle", time]]);

    // ----- the cat eats, then dances when everyone is at the table -----
    cat.group.position.copy(CAT_SPOT);
    cat.group.rotation.y = 0;
    yarn.rotation.y = Math.sin(time * 0.6) * 0.3;
    const party = smooth(T.talk[0], T.talk[0] + 0.03, p);
    const snack = smooth(0, 0.4, (time % 12) - 8) * (1 - smooth(10.6, 11.2, time % 12));   // eats ~3 s out of every 12
    cat.pose([["idle", time, (1 - party) * (1 - snack)], ["eat", time * 0.8, (1 - party) * snack], ["dance", time, party]]);

    // ----- cards rise from the table and face the camera -----
    cards.forEach((card, i) => {
      const t = smooth(0.8 + i * 0.03, 0.9 + i * 0.03, p);
      card.visible = t > 0.01;
      card.position.lerpVectors(tmpV2.set(TABLE.x, TABLE_TOP, TABLE.z), card.userData.target, t);
      card.position.y += Math.sin(time * 2 + i) * 0.04 * t;
      card.scale.setScalar(Math.max(0.001, t * (1 + Math.sin(t * Math.PI) * 0.2)));
      card.quaternion.copy(camera.quaternion);
    });

    // camera follows the keyframes, plus a small mouse parallax
    cameraAt(p);
    pointer.sx = lerp(pointer.sx, pointer.x, 0.05);
    pointer.sy = lerp(pointer.sy, pointer.y, 0.05);
    const close = 1 - smooth(0.27, 0.31, p) * (1 - smooth(0.41, 0.46, p));   // less wobble in the close-up
    camera.position.copy(camPos).add(tmp.set(pointer.sx * 0.35 * close, -pointer.sy * 0.2 * close, 0));
    camera.lookAt(camLook);
    if (camOverride) { camera.position.set(...camOverride[0]); camera.lookAt(...camOverride[1]); }
  }

  // ---------- captions and progress bar ----------
  function updateCaptions(p) {
    for (const c of captions) {
      const from = parseFloat(c.dataset.from), to = parseFloat(c.dataset.to);
      const o = smooth(from, from + 0.025, p + (from === 0 ? 1 : 0)) * (1 - smooth(to - 0.025, to, p));
      c.style.opacity = o;
      c.style.setProperty("--o", o);
      c.classList.toggle("visible", o > 0.5);
    }
    progressBar.style.width = `${p * 100}%`;
  }

  // ---------- speed: glue static models together ----------
  // Hundreds of small meshes mean hundreds of draw calls. Meshes that share a material and never move
  // are merged into one, so the GPU draws the whole garden and kitchen in a few dozen calls.
  function mergeStatic(group) {
    group.updateMatrixWorld(true);
    const toGroup = new THREE.Matrix4().copy(group.matrixWorld).invert();
    const buckets = new Map();
    group.traverseVisible((o) => {
      if (!o.isMesh || Array.isArray(o.material)) return;
      const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
      for (const name of Object.keys(g.attributes)) if (!["position", "normal", "uv"].includes(name)) g.deleteAttribute(name);
      g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(toGroup, o.matrixWorld));
      const key = `${o.material.uuid}|${Object.keys(g.attributes).sort().join()}|${o.castShadow}`;
      if (!buckets.has(key)) buckets.set(key, { material: o.material, cast: o.castShadow, list: [] });
      buckets.get(key).list.push(g);
    });
    group.clear();
    for (const { material, cast, list } of buckets.values()) {
      const merged = mergeGeometries(list);
      list.forEach((g) => g.dispose());
      if (!merged) continue;
      const m = new THREE.Mesh(merged, material);
      m.castShadow = cast;
      m.receiveShadow = true;
      group.add(m);
    }
  }
  mergeStatic(scenery);

  // ---------- speed: if this computer struggles, drop the expensive extras ----------
  let slowFrames = 0, frameCount = 0, quality = 2;
  function adaptQuality(dt) {
    frameCount++;
    if (frameCount < 30) return;               // ignore the first frames while things warm up
    slowFrames = dt > 1 / 40 ? slowFrames + 1 : Math.max(0, slowFrames - 1);
    if (slowFrames < 45 || quality === 0) return;
    slowFrames = 0;
    quality--;
    if (quality === 1) {                       // step 1: no glow, fewer pixels
      composer = null;
      pixelRatio = 1;
    } else {                                   // step 2: simple shadows, even fewer pixels
      pixelRatio = 0.8;
      renderer.shadowMap.type = THREE.PCFShadowMap;
      sun.shadow.mapSize.set(1024, 1024);
      sun.shadow.map?.dispose();
      sun.shadow.map = null;
      scene.traverse((o) => { if (o.material && !Array.isArray(o.material)) o.material.needsUpdate = true; });
    }
    renderer.setPixelRatio(pixelRatio);
    resize();
  }

  // ---------- main loop ----------
  const clock = new THREE.Clock();
  function frame() {
    requestAnimationFrame(frame);
    if (!onScreen) return;
    const dt = Math.min(clock.getDelta(), 0.1);
    adaptQuality(dt);
    p = lerp(p, target, 1 - Math.pow(0.0005, dt));   // smooth the scroll a little
    if (Math.abs(p - target) < 0.0001) p = target;
    update(p, clock.elapsedTime);
    updateCaptions(p);
    if (composer) composer.render(); else renderer.render(scene, camera);
  }

  resize();
  readScroll();
  p = target;
  frame();
  loading.classList.add("hidden");
  if (params.has("debug")) window.__domik = { scene, camera, models, dad, mom, boy, girl, cat, dog, setP: (v) => { target = p = v; }, cam: (pos, look) => { camOverride = pos ? [pos, look] : null; } };
}

if (renderer) init().catch((err) => { console.error(err); startFallback(); });
