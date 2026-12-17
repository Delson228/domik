// Domik landing: a 3D family morning that plays as you scroll.
// Everything is a pure function of the scroll position p (0..1):
// scroll down and the story goes forward, scroll up and it plays backwards.
import * as THREE from "three";

const canvas = document.getElementById("scene");
const story = document.getElementById("story");
const loading = document.getElementById("loading");
const captions = [...document.querySelectorAll(".caption[data-from]")];
const progressBar = document.querySelector(".story-progress span");
const stats = JSON.parse(document.getElementById("landing-stats").textContent);
const isSmall = window.matchMedia("(max-width: 700px)").matches;

// The "chaos" palette, same as the CSS
const C = {
  lime: 0xc6ff00, pink: 0xff00a8, blue: 0x0011ff, orange: 0xff5e00, purple: 0x7b00ff,
  cyan: 0x00ffd5, brown: 0x6b3e1f, yellow: 0xfff200, ink: 0x111111, paper: 0xfffdf2,
  skin: 0xffc39a, skinDark: 0xc98a5a, white: 0xffffff,
};

// ---------- small math helpers ----------
const clamp01 = (x) => Math.min(1, Math.max(0, x));
const smooth = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;

function startFallback() {
  document.body.classList.add("no-webgl");
  captions.forEach((c) => c.style.setProperty("--o", 1));
}

let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
} catch (err) {
  startFallback();
}
if (renderer) init();

function init() {
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, isSmall ? 1.5 : 1.75));
  renderer.shadowMap.enabled = !isSmall;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const scene = new THREE.Scene();
  const skyNight = new THREE.Color(C.purple);
  const skyMorning = new THREE.Color(C.pink);
  scene.background = skyNight.clone();
  scene.fog = new THREE.Fog(C.purple, 30, 70);

  const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 200);
  const world = new THREE.Group();
  scene.add(world);

  // ---------- materials and builders ----------
  const materials = new Map();
  function mat(color, extra = {}) {
    const key = color + JSON.stringify(extra);
    if (!extra.transparent && materials.has(key)) return materials.get(key);
    const m = new THREE.MeshToonMaterial({ color, ...extra });
    if (!extra.transparent) materials.set(key, m);
    return m;
  }
  function glow(color) { return new THREE.MeshBasicMaterial({ color }); }
  function mesh(geometry, material, x = 0, y = 0, z = 0, parent = world) {
    const m = new THREE.Mesh(geometry, material);
    m.position.set(x, y, z);
    m.castShadow = true;
    m.receiveShadow = true;
    parent.add(m);
    return m;
  }
  function box(w, h, d, color, x, y, z, parent) {
    return mesh(new THREE.BoxGeometry(w, h, d), typeof color === "number" ? mat(color) : color, x, y, z, parent);
  }

  // ---------- lights ----------
  const hemi = new THREE.HemisphereLight(C.cyan, C.brown, 1.3);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(C.yellow, 1.2);
  sun.position.set(9, 14, 8);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  Object.assign(sun.shadow.camera, { left: -12, right: 12, top: 12, bottom: -12, near: 1, far: 50 });
  scene.add(sun);
  const lamp = new THREE.PointLight(C.orange, 0, 9, 1.4);
  lamp.position.set(0.6, 2.2, 0.5);
  world.add(lamp);

  // ---------- outside ----------
  const ground = mesh(new THREE.CircleGeometry(45, 48), mat(C.lime), 0, 0, 0);
  ground.rotation.x = -Math.PI / 2;
  ground.castShadow = false;
  box(1.2, 0.04, 6, C.pink, -1.6, 0.02, 5.5); // path to the door

  const starGeo = new THREE.BufferGeometry();
  const starPos = [];
  for (let i = 0; i < 350; i++) {
    const a = Math.random() * Math.PI * 2, r = 30 + Math.random() * 25;
    starPos.push(Math.cos(a) * r, 8 + Math.random() * 30, Math.sin(a) * r);
  }
  starGeo.setAttribute("position", new THREE.Float32BufferAttribute(starPos, 3));
  const starMat = new THREE.PointsMaterial({ color: C.yellow, size: 0.35, transparent: true });
  scene.add(new THREE.Points(starGeo, starMat));
  const sunBall = mesh(new THREE.SphereGeometry(3, 24, 16), glow(C.orange), -20, -2, -30, scene);

  function tree(x, z, s, color) {
    box(0.35 * s, 1.4 * s, 0.35 * s, C.brown, x, 0.7 * s, z);
    const crown = mesh(new THREE.IcosahedronGeometry(1.1 * s, 0), mat(color), x, 2 * s, z);
    crown.rotation.set(Math.random(), Math.random(), 0);
  }
  [[-7, -3, 1.2, C.cyan], [-6, 4, 0.9, C.pink], [7, -4, 1.4, C.blue], [6.5, 3.5, 1, C.orange],
   [-3, -8, 1.3, C.yellow], [4, -8, 1.1, C.cyan], [-9.5, 0.5, 1, C.blue], [9.5, 0, 0.8, C.pink]]
    .forEach(([x, z, s, c]) => tree(x, z, s, c));

  // ---------- the house ----------
  const floorTex = (() => {
    const c = document.createElement("canvas");
    c.width = c.height = 128;
    const g = c.getContext("2d");
    for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) {
      g.fillStyle = (i + j) % 2 ? "#ff5e00" : "#fff200";
      g.fillRect(i * 16, j * 16, 16, 16);
    }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.magFilter = THREE.NearestFilter;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(3, 2.5);
    return t;
  })();
  box(6, 0.2, 5, new THREE.MeshToonMaterial({ map: floorTex }), 0, 0, 0);
  box(6, 3, 0.2, C.pink, 0, 1.6, -2.5);           // back wall
  box(0.2, 3, 5, C.cyan, -3, 1.6, 0);             // left wall
  box(0.2, 3, 5, C.cyan, 3, 1.6, 0);              // right wall
  box(0.26, 1.1, 1.4, glow(C.yellow), 3, 1.8, 0.6);  // side window
  box(0.26, 1.1, 1.4, glow(C.yellow), -3, 1.8, 0.8);

  // Front wall fades away when the camera walks in
  const front = new THREE.Group();
  world.add(front);
  const frontMats = [];
  function frontPart(w, h, d, color, x, y, z, isGlow = false) {
    const m = isGlow ? new THREE.MeshBasicMaterial({ color, transparent: true })
      : new THREE.MeshToonMaterial({ color, transparent: true });
    frontMats.push(m);
    return box(w, h, d, m, x, y, z, front);
  }
  frontPart(6, 3, 0.2, C.blue, 0, 1.6, 2.5);
  frontPart(1.0, 1.9, 0.26, C.brown, -1.6, 1.05, 2.5);
  frontPart(1.3, 0.9, 0.26, C.yellow, 0.4, 1.9, 2.5, true);
  frontPart(1.3, 0.9, 0.26, C.yellow, 2.0, 1.9, 2.5, true);
  frontPart(0.12, 0.12, 0.1, C.yellow, -1.25, 1.0, 2.65); // door knob

  // Roof: a 4-sided cone. It lifts off at the end so the camera can look down.
  const roof = new THREE.Group();
  world.add(roof);
  const roofMat = new THREE.MeshToonMaterial({ color: C.orange, transparent: true });
  const roofMesh = mesh(new THREE.ConeGeometry(4.9, 2.4, 4), roofMat, 0, 4.3, 0, roof);
  roofMesh.rotation.y = Math.PI / 4;
  roofMesh.scale.z = 0.85;
  roofMesh.castShadow = false;
  const chimneyMat = new THREE.MeshToonMaterial({ color: C.brown, transparent: true });
  box(0.6, 1.4, 0.6, chimneyMat, 1.7, 4.6, -0.9, roof);

  // ---------- kitchen ----------
  box(2.6, 0.9, 0.7, C.blue, -1.5, 0.55, -2.05);      // counter
  box(2.7, 0.08, 0.8, C.yellow, -1.5, 1.04, -2.05);   // counter top
  box(2.6, 0.7, 0.4, C.lime, -1.5, 2.4, -2.2);        // cabinets
  box(0.8, 2.0, 0.7, C.paper, 0.8, 1.1, -2.05);       // fridge
  box(0.06, 0.5, 0.06, C.ink, 0.5, 1.5, -1.68);
  // coffee machine
  box(0.45, 0.6, 0.4, C.ink, -1.9, 1.38, -2.15);
  box(0.52, 0.12, 0.46, C.pink, -1.9, 1.72, -2.15);
  box(0.1, 0.08, 0.12, C.ink, -1.9, 1.52, -1.92);
  const button = mesh(new THREE.SphereGeometry(0.04, 10, 8), glow(C.cyan), -1.75, 1.58, -1.94);
  // the cup on the counter, coffee inside grows while brewing
  const cupGeo = new THREE.CylinderGeometry(0.08, 0.065, 0.16, 16, 1, true);
  const cupMat = new THREE.MeshToonMaterial({ color: C.white, side: THREE.DoubleSide });
  const counterCup = mesh(cupGeo, cupMat, -1.9, 1.16, -1.9);
  const coffee = mesh(new THREE.CylinderGeometry(0.072, 0.062, 0.14, 16), mat(C.brown), -1.9, 1.1, -1.9);
  const stream = mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.24, 6), mat(C.brown), -1.9, 1.38, -1.91);
  const steam = [];
  for (let i = 0; i < 10; i++) {
    const puff = mesh(new THREE.SphereGeometry(0.035, 8, 6),
      new THREE.MeshBasicMaterial({ color: C.white, transparent: true }), 0, 0, 0);
    puff.castShadow = false;
    steam.push(puff);
  }

  // ---------- dining table ----------
  box(3.6, 0.02, 2.3, C.purple, 0.6, 0.115, 0.5);      // rug
  box(2.6, 0.1, 1.2, C.orange, 0.6, 0.9, 0.5);         // table top
  for (const [dx, dz] of [[-1.2, -0.5], [1.2, -0.5], [-1.2, 0.5], [1.2, 0.5]]) {
    box(0.1, 0.75, 0.1, C.ink, 0.6 + dx, 0.47, 0.5 + dz);
  }
  function chair(x, z, rotY, color) {
    const g = new THREE.Group();
    g.position.set(x, 0.1, z);
    g.rotation.y = rotY;
    world.add(g);
    box(0.5, 0.08, 0.5, color, 0, 0.45, 0, g);
    box(0.5, 0.6, 0.08, color, 0, 0.78, -0.24, g);
    for (const [dx, dz] of [[-0.2, -0.2], [0.2, -0.2], [-0.2, 0.2], [0.2, 0.2]]) box(0.06, 0.45, 0.06, C.ink, dx, 0.22, dz, g);
  }
  const SEATS = {
    mom: [0.0, -0.4, 0], tim: [1.2, -0.4, 0], sofia: [-0.95, 0.5, Math.PI / 2], dad: [2.15, 0.5, -Math.PI / 2],
  };
  chair(...SEATS.mom, C.cyan);
  chair(...SEATS.tim, C.lime);
  chair(...SEATS.sofia, C.yellow);
  chair(...SEATS.dad, C.pink);
  // lamp above the table
  // (the lamp hangs from the roof, so it flies away with it at the end)
  box(0.03, 0.7, 0.03, C.ink, 0.6, 2.75, 0.5, roof);
  const shade = mesh(new THREE.ConeGeometry(0.4, 0.35, 20, 1, true), new THREE.MeshToonMaterial({ color: C.pink, side: THREE.DoubleSide }), 0.6, 2.3, 0.5, roof);
  shade.castShadow = false;
  const bulb = mesh(new THREE.SphereGeometry(0.1, 12, 8), glow(C.yellow), 0.6, 2.18, 0.5, roof);
  bulb.castShadow = false;
  // plant and wall art
  mesh(new THREE.CylinderGeometry(0.25, 0.2, 0.45, 12), mat(C.orange), 2.5, 0.33, -2.0);
  mesh(new THREE.IcosahedronGeometry(0.45, 0), mat(C.lime), 2.5, 0.9, -2.0);
  box(0.9, 0.6, 0.05, C.blue, 1.9, 2.0, -2.38);
  box(0.5, 0.5, 0.05, C.lime, 2.0, 2.0, -2.35);

  // ---------- people ----------
  function makePerson({ s = 1, shirt, pants, skin = C.skin, hair = C.ink, longHair = false }) {
    const group = new THREE.Group();
    const hipY = 0.82 * s;
    const hips = new THREE.Group();
    hips.position.y = hipY;
    group.add(hips);
    const limb = (radius, length, color, parent, x, y, len) => {
      const pivot = new THREE.Group();
      pivot.position.set(x, y, 0);
      parent.add(pivot);
      mesh(new THREE.CapsuleGeometry(radius, length, 4, 8), mat(color), 0, -len, 0, pivot);
      return pivot;
    };
    const legL = limb(0.09 * s, 0.6 * s, pants, hips, -0.11 * s, 0, 0.38 * s);
    const legR = limb(0.09 * s, 0.6 * s, pants, hips, 0.11 * s, 0, 0.38 * s);
    for (const leg of [legL, legR]) box(0.16 * s, 0.09 * s, 0.26 * s, C.ink, 0, -0.78 * s, 0.05 * s, leg);
    mesh(new THREE.CapsuleGeometry(0.21 * s, 0.4 * s, 4, 12), mat(shirt), 0, 0.33 * s, 0, hips);
    const armL = limb(0.065 * s, 0.42 * s, shirt, hips, -0.28 * s, 0.58 * s, 0.26 * s);
    const armR = limb(0.065 * s, 0.42 * s, shirt, hips, 0.28 * s, 0.58 * s, 0.26 * s);
    for (const arm of [armL, armR]) mesh(new THREE.SphereGeometry(0.07 * s, 10, 8), mat(skin), 0, -0.55 * s, 0, arm);
    const head = new THREE.Group();
    head.position.y = 0.9 * s;
    hips.add(head);
    mesh(new THREE.SphereGeometry(0.18 * s, 18, 14), mat(skin), 0, 0, 0, head);
    const hairMesh = mesh(new THREE.SphereGeometry(0.19 * s, 18, 12, 0, Math.PI * 2, 0, Math.PI / 2.1), mat(hair), 0, 0.02 * s, -0.015 * s, head);
    hairMesh.rotation.x = -0.25;
    if (longHair) box(0.34 * s, 0.32 * s, 0.1 * s, hair, 0, -0.12 * s, -0.13 * s, head);
    for (const x of [-0.065, 0.065]) mesh(new THREE.SphereGeometry(0.025 * s, 8, 6), mat(C.ink), x * s, 0.02 * s, 0.165 * s, head);
    mesh(new THREE.BoxGeometry(0.08 * s, 0.02 * s, 0.02 * s), mat(C.pink), 0, -0.07 * s, 0.17 * s, head);
    world.add(group);
    return { group, hips, legL, legR, armL, armR, head, s, hipY };
  }

  function sit(person, [x, z, rotY]) {
    person.group.position.set(x, 0.1 + 0.53 - person.hipY, z);
    person.group.rotation.y = rotY;
    person.legL.rotation.x = person.legR.rotation.x = -Math.PI / 2;
    person.armL.rotation.x = person.armR.rotation.x = -0.7;
  }

  const dad = makePerson({ s: 1, shirt: C.blue, pants: C.brown, hair: C.ink });
  const mom = makePerson({ s: 0.95, shirt: C.pink, pants: C.purple, hair: C.orange, longHair: true });
  const tim = makePerson({ s: 0.72, shirt: C.orange, pants: C.blue, hair: C.brown, skin: C.skinDark });
  const sofia = makePerson({ s: 0.68, shirt: C.cyan, pants: C.pink, hair: C.yellow, longHair: true });
  sit(mom, SEATS.mom);
  sit(tim, SEATS.tim);
  sit(sofia, SEATS.sofia);
  const family = [mom, tim, sofia];

  // Dad's coffee cup in his hand and later on the table
  const handCup = new THREE.Mesh(cupGeo, cupMat);
  handCup.add(new THREE.Mesh(new THREE.CylinderGeometry(0.072, 0.062, 0.14, 16), mat(C.brown)));
  handCup.position.set(0, -0.62, 0.06);
  dad.armR.add(handCup);
  const tableCup = mesh(cupGeo, cupMat, 1.65, 1.03, 0.55);
  mesh(new THREE.CylinderGeometry(0.072, 0.062, 0.14, 16), mat(C.brown), 0, -0.01, 0, tableCup);

  // Dad's walk from the coffee machine to his chair
  const DAD_START = new THREE.Vector3(-1.1, 0.1, -1.45);
  const walkPath = new THREE.CatmullRomCurve3([
    DAD_START, new THREE.Vector3(-0.2, 0.1, -1.35), new THREE.Vector3(1.4, 0.1, -1.4),
    new THREE.Vector3(2.3, 0.1, -0.9), new THREE.Vector3(2.45, 0.1, -0.1), new THREE.Vector3(SEATS.dad[0], 0.1, SEATS.dad[1]),
  ]);
  const yawToMachine = Math.atan2(-1.9 - DAD_START.x, -2.1 - DAD_START.z);

  // ---------- floating cards with real numbers from the database ----------
  function cardTexture(title, value, bg) {
    const c = document.createElement("canvas");
    c.width = 512; c.height = 300;
    const g = c.getContext("2d");
    g.fillStyle = "#111"; g.beginPath(); g.roundRect(14, 14, 490, 278, 36); g.fill();
    g.fillStyle = bg; g.beginPath(); g.roundRect(4, 4, 486, 274, 32); g.fill();
    g.lineWidth = 8; g.strokeStyle = "#111"; g.stroke();
    g.fillStyle = "#111";
    g.font = 'bold 46px "Comic Neue", "Comic Sans MS", sans-serif';
    g.fillText(title, 32, 82);
    g.font = '64px "Rubik Mono One", "Arial Black", sans-serif';
    let size = 64;
    while (g.measureText(value).width > 440 && size > 24) { size -= 4; g.font = `${size}px "Rubik Mono One", "Arial Black", sans-serif`; }
    g.fillText(value, 32, 200);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }
  const cards = [];
  function makeCards() {
    const specs = [
      ["Chores", `${stats.open_tasks} open`, "#fff200", [-0.75, 2.35, 0.75]],
      ["Spent", stats.spent, "#00ffd5", [0.6, 2.75, 0.45]],
      ["Shopping", `${stats.to_buy} to buy`, "#c6ff00", [1.95, 2.35, 0.75]],
    ];
    for (const [title, value, bg, target] of specs) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(1.25, 0.73),
        new THREE.MeshBasicMaterial({ map: cardTexture(title, value, bg), transparent: true }));
      m.userData.target = new THREE.Vector3(...target);
      m.visible = false;
      world.add(m);
      cards.push(m);
    }
  }
  (document.fonts ? document.fonts.ready : Promise.resolve()).then(makeCards);

  // ---------- camera path: [p, position, look-at] ----------
  const KEYS = [
    [0.00, [11, 6.5, 15], [0.3, 2.0, 0]],
    [0.12, [5.5, 3.8, 10], [0.3, 1.8, 0]],
    [0.22, [0.8, 2.6, 5.6], [-0.4, 1.5, -1.0]],
    [0.32, [-2.55, 2.15, 0.9], [-1.6, 1.3, -1.9]],
    [0.42, [-1.75, 1.6, -0.45], [-1.85, 1.2, -1.95]],
    [0.52, [-0.2, 2.7, 3.7], [1.4, 1.1, -0.9]],
    [0.62, [0.7, 2.5, 4.4], [1.3, 1.0, 0.0]],
    [0.74, [0.6, 2.2, 4.0], [0.6, 1.0, 0.2]],
    [0.86, [0.6, 6.0, 3.6], [0.6, 1.5, 0.4]],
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

  // ---------- input: scroll, mouse parallax, drag to spin ----------
  let target = 0, p = 0;
  const pointer = { x: 0, y: 0, sx: 0, sy: 0 };
  let dragAngle = 0, dragging = false, lastX = 0, spin = 0;

  function readScroll() {
    const total = story.offsetHeight - window.innerHeight;
    target = total > 0 ? clamp01(-story.getBoundingClientRect().top / total) : 0;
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
  function update(p, time) {
    // sky: night -> pink morning; stars fade; sun rises
    scene.background.lerpColors(skyNight, skyMorning, smooth(0.05, 0.3, p));
    scene.fog.color.copy(scene.background);
    starMat.opacity = 1 - smooth(0.05, 0.25, p);
    sunBall.position.y = lerp(-2, 14, smooth(0.05, 0.4, p));
    sun.intensity = lerp(1.2, 2.4, smooth(0.05, 0.3, p));
    lamp.intensity = lerp(0, 6, smooth(0.55, 0.7, p));

    // the house spins at the start (by itself, or by dragging) and turns to face us when scrolling starts
    const free = 1 - smooth(0.0, 0.1, p);
    if (!dragging) spin += 0.003;
    world.rotation.y = free * Math.sin(spin) * 0.6 + free * dragAngle;

    // front wall fades as we walk in, the roof flies off at the end
    const frontOpacity = 1 - smooth(0.13, 0.22, p);
    frontMats.forEach((m) => { m.opacity = frontOpacity; });
    front.visible = frontOpacity > 0.01;
    const lift = smooth(0.74, 0.86, p);
    roof.position.y = lift * 9;
    roof.rotation.z = lift * 0.5;
    roofMat.opacity = chimneyMat.opacity = 1 - smooth(0.78, 0.86, p);
    roof.visible = lift < 0.99;

    // coffee: press the button, fill the cup, steam
    const press = smooth(0.27, 0.31, p) - smooth(0.32, 0.35, p);
    button.scale.setScalar(1 + press * 0.8);
    const fill = smooth(0.31, 0.42, p);
    coffee.scale.y = Math.max(0.01, fill);
    coffee.position.y = 1.03 + 0.07 * fill;
    stream.visible = p > 0.31 && p < 0.42;
    const holding = p >= 0.44;
    counterCup.visible = coffee.visible = !holding;
    steam.forEach((puff, i) => {
      const k = (time * 0.35 + i / steam.length) % 1;
      const src = holding ? handCup.getWorldPosition(tmp) : tmp.set(-1.9, 1.2, -1.9);
      puff.position.set(src.x + Math.sin(i * 7 + time) * 0.05, src.y + 0.08 + k * 0.5, src.z + Math.cos(i * 3) * 0.04);
      puff.material.opacity = (1 - k) * 0.7 * smooth(0.33, 0.38, p) * (1 - smooth(0.7, 0.8, p));
      puff.visible = puff.material.opacity > 0.01;
    });

    // dad: brew, pick up the cup, walk to the table, sit, talk
    const walk = smooth(0.45, 0.61, p);
    const sitting = smooth(0.61, 0.66, p);
    const pos = walkPath.getPointAt(walk);
    dad.group.position.set(pos.x, lerp(0.1, 0.1 + 0.53 - dad.hipY, sitting), pos.z);
    let yaw = yawToMachine;
    if (walk > 0 && walk < 1) {
      const tangent = walkPath.getTangentAt(walk);
      yaw = Math.atan2(tangent.x, tangent.z);
    } else if (walk >= 1) {
      yaw = lerp(Math.atan2(walkPath.getTangentAt(1).x, walkPath.getTangentAt(1).z), SEATS.dad[2], sitting);
    }
    dad.group.rotation.y = yaw;
    const stride = Math.sin(walk * Math.PI * 14) * 0.6 * (walk > 0 && walk < 1 ? 1 : 0);
    dad.legL.rotation.x = lerp(stride, -Math.PI / 2, sitting);
    dad.legR.rotation.x = lerp(-stride, -Math.PI / 2, sitting);
    dad.armL.rotation.x = lerp(-stride * 0.8, -0.7, sitting);
    const reach = -1.3 * press;
    const hold = holding ? -1.0 : 0;
    dad.armR.rotation.x = lerp(reach + hold, -0.7, sitting);
    handCup.visible = holding && p < 0.66;
    tableCup.visible = p >= 0.66;

    // the family talks: heads nod, arms wave a little
    const talk = smooth(0.62, 0.7, p);
    [...family, dad].forEach((person, i) => {
      person.head.rotation.x = Math.sin(time * 3 + i * 1.7) * 0.12 * talk;
      person.head.rotation.y = Math.sin(time * 1.3 + i) * 0.25 * talk;
      if (person !== dad || sitting >= 1) {
        person.armL.rotation.x = -0.7 - Math.max(0, Math.sin(time * 2.2 + i * 2)) * 0.6 * talk;
      }
    });
    mom.hips.position.y = mom.hipY + Math.abs(Math.sin(time * 6)) * 0.02 * talk;

    // cards rise from the table at the end and face the camera
    const show = smooth(0.8, 0.93, p);
    cards.forEach((card, i) => {
      const t = smooth(0.8 + i * 0.03, 0.9 + i * 0.03, p);
      card.visible = show > 0.01;
      card.position.lerpVectors(tmp.set(0.6, 1.0, 0.5), card.userData.target, t);
      card.position.y += Math.sin(time * 2 + i) * 0.04 * t;
      card.scale.setScalar(Math.max(0.001, t * (1 + Math.sin(t * Math.PI) * 0.2)));
      card.quaternion.copy(camera.quaternion);
    });

    // camera follows the keyframes, plus a small mouse parallax
    cameraAt(p);
    pointer.sx = lerp(pointer.sx, pointer.x, 0.05);
    pointer.sy = lerp(pointer.sy, pointer.y, 0.05);
    camera.position.copy(camPos).add(tmp.set(pointer.sx * 0.35, -pointer.sy * 0.2, 0));
    camera.lookAt(camLook);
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

  // ---------- main loop ----------
  const clock = new THREE.Clock();
  function frame() {
    requestAnimationFrame(frame);
    if (!onScreen) return;
    const dt = Math.min(clock.getDelta(), 0.1);
    p = lerp(p, target, 1 - Math.pow(0.0005, dt));   // smooth the scroll a little
    if (Math.abs(p - target) < 0.0001) p = target;
    update(p, clock.elapsedTime);
    updateCaptions(p);
    renderer.render(scene, camera);
  }

  resize();
  readScroll();
  p = target;
  frame();
  loading.classList.add("hidden");
}
