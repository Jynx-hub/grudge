// Hollowbrook in 3D: a low-poly town at dusk that you walk around, drawn with Three.js (loaded
// through the import map in index.html, no build step).
//
// Like the rest of the UI this only draws what it is handed. The cast (names, emoji, moods,
// prices) comes from /api/state. The gossip arcs (who told whom, and the tie between them) and
// the list of who calls on whom are worked out in app.js from /api/graph. Shops and townsfolk
// are varied by a hash of the character's name, never by who they are, and nobody in here says
// a word the API did not return.
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { buildFigure, poseFigure } from "./people.js";

const MOOD = { calm: "#8fc27a", wary: "#e8bd4a", hostile: "#e5483b", banned: "#9b958c" };
const NEUTRAL = "#c9b28f";
const GOLD = "#ffd27a";
const HORIZON = "#c9774f";
const TAU = Math.PI * 2;
const EMOJI_FONT = '"Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif';

const WALLS = ["#d9c2a0", "#c8a988", "#e2d2b4", "#b99672", "#cdb692", "#bfa27e"];
const ROOFS = ["#8a3b2e", "#6e4a35", "#7a3040", "#4f5d6e", "#5d6b3f", "#8a5a2b"];
const AWNINGS = ["#b5473a", "#3f7f78", "#c58b2e", "#6a4f8f", "#4f7a3f", "#a8553f"];
const GOODS = ["#c9a24a", "#8a3b2e", "#5d6b3f", "#3f6f78", "#d9c2a0", "#6a4f8f"];
const DARK_PANE = "#2a2420";

const BADGE_PX = 256;
const SPRITE_SIZE = 2.4;
const MAX_SHOP_LIGHTS = 6;
const FLY_MS = 1500;
const PITCH = 6.4; // distance between neighbouring shops along their arc
const SPAN = 1.9; // the widest that arc opens (radians), so every shopfront still faces the viewer
const SWAY = 0.3; // how far (radians) the idle camera drifts either side of the front view

const WALK = 4.2; // units per second
const RUN = 7.6;
const STROLL = 3; // a villager on an errand
const BODY = 0.36; // the player's radius when bumping into things
const NEAR = 3.4; // close enough to a villager to talk
const NEARBY = 11; // close enough to show up in the roster strip under the town
const OPEN_ROOF = 5.6; // closer than this to a shop and its roof fades, to show who is inside
const FOLLOW = { distance: 12.5, lift: 0.42 }; // where the camera rides behind the player
const CHAT_MS = 5200;
const SAY_MS = 9000;
const CONFRONT_MS = 4200; // how long the guard has her say before the player is marched off
const TELL_MS = 4600; // how long each of a mob says their piece before the march begins
const TELL_GAP = 1100; // ...and how far apart they start, so the lines come one after another
const GATHER_MS = 14000; // longest a mob waits for its slowest member before it gets on with it
const MARCH = 2.4; // the player's pace when the town walks them out: under STROLL, so the mob keeps up
const MARCH_MS = 25000; // a march that has stalled on something ends at the gate anyway
const ROAD_HALF = 1.5; // half the width the player can use on the road out through the south gate

const key = (name) => String(name == null ? "" : name).toLowerCase();
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const turn = (angle) => Math.atan2(Math.sin(angle), Math.cos(angle)); // the short way round

function hashOf(text) {
  let h = 2166136261;
  for (const ch of String(text)) {
    h ^= ch.codePointAt(0);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Faceted normals, so cones and cylinders read as low-poly under plain Lambert shading.
function faceted(geometry) {
  const flat = geometry.toNonIndexed();
  flat.computeVertexNormals();
  return flat;
}

function glowTexture() {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const ctx = c.getContext("2d");
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, "rgba(255,255,255,1)");
  g.addColorStop(0.25, "rgba(255,255,255,0.55)");
  g.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// A memory that never left its owner: a spiral settling onto the character.
class Swirl extends THREE.Curve {
  constructor(center, radius, height, turns) {
    super();
    this.center = center.clone();
    this.radius = radius;
    this.height = height;
    this.turns = turns;
  }

  getPoint(t, target = new THREE.Vector3()) {
    const angle = t * this.turns * TAU;
    const r = this.radius * (1 - 0.35 * t);
    return target.set(
      this.center.x + Math.cos(angle) * r,
      this.center.y + this.height * (0.6 - t),
      this.center.z + Math.sin(angle) * r
    );
  }
}

function h(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

// True while the keyboard belongs to a text box, so walking keys are left alone.
function typing() {
  const el = document.activeElement;
  return Boolean(el) && (el.tagName === "TEXTAREA" || el.tagName === "INPUT" || el.isContentEditable);
}

// handlers: {onSelect(name), onApproach(name), onTalk(name), onWalk(), onNearby(names)}: a shop was clicked, the
// player walked up to someone, the player asked to talk to them, the player set off walking, the
// set of villagers close to the player changed.
// Throws if WebGL is unavailable; app.js falls back to the 2D roster.
export function createTownScene(canvas, labelLayer, handlers = {}) {
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.2;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.shadowMap.autoUpdate = false; // the buildings are static: bake shadows once per rebuild
  let pixelRatio = Math.min(window.devicePixelRatio || 1, 2);

  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(HORIZON, 62, 175);

  const camera = new THREE.PerspectiveCamera(50, 1, 0.5, 700);
  camera.position.set(0, 26, 40);

  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.enablePan = false;
  controls.minDistance = 6;
  controls.maxDistance = 95;
  controls.minPolarAngle = 0.45;
  controls.maxPolarAngle = 1.45;
  // Orbit stays on the plaza side of the shops: from behind them there is nothing to see but walls.
  controls.minAzimuthAngle = -1.25;
  controls.maxAzimuthAngle = 1.25;
  controls.rotateSpeed = 0.55;
  controls.autoRotateSpeed = 0.4;
  controls.target.set(0, 3, 0);

  let W = 1;
  let H = 1;
  let rem = 16; // the page's root font size: the labels are sized in it
  let free = null; // the part of the window not covered by panels, in CSS px
  let drop = 0.58; // how far down the free area the camera's target sits
  let arc = 16; // radius of the arc the shops stand on, around the well
  let half = 12; // half the width of that arc
  let plaza = 8; // radius of the cobbled square
  let bound = 28; // how far from the well the town reaches

  // ---------- shared pieces ----------

  const box = new THREE.BoxGeometry(1, 1, 1);
  const pyramid = faceted(new THREE.ConeGeometry(1, 1, 4).rotateY(Math.PI / 4));
  const haloGeo = new THREE.RingGeometry(0.95, 1.12, 40).rotateX(-Math.PI / 2);
  const squareGeo = new THREE.CircleGeometry(1, 40).rotateX(-Math.PI / 2);
  const barrelGeo = faceted(new THREE.CylinderGeometry(0.34, 0.3, 0.86, 8));
  const trunkGeo = faceted(new THREE.CylinderGeometry(0.2, 0.28, 1, 6));
  const canopyGeo = new THREE.IcosahedronGeometry(1, 0);
  const glow = glowTexture();
  const windowMat = new THREE.MeshBasicMaterial({ color: "#ffcf7d", toneMapped: false });
  const hitMat = new THREE.MeshBasicMaterial({ visible: false });
  const lamberts = new Map();
  const lambert = (color) => {
    if (!lamberts.has(color)) lamberts.set(color, new THREE.MeshLambertMaterial({ color }));
    return lamberts.get(color);
  };

  function part(parent, geometry, material, sx, sy, sz, x, y, z, castShadow = true) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.scale.set(sx, sy, sz);
    mesh.position.set(x, y, z);
    mesh.castShadow = castShadow;
    parent.add(mesh);
    return mesh;
  }

  function glowSprite(parent, color, size, opacity, x, y, z) {
    const sprite = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: glow,
        color,
        opacity,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        fog: false,
        toneMapped: false,
      })
    );
    sprite.scale.setScalar(size);
    sprite.position.set(x, y, z);
    parent.add(sprite);
    return sprite;
  }

  // ---------- what the player cannot walk through ----------

  const WELL = { x: 0, z: 0, r: 1.3 };
  let circles = [WELL]; // {x, z, r} in the world
  let boxes = []; // rectangles in a building's own frame
  const local = new THREE.Vector3();

  // A rectangle (centre cx, cz; half sizes hw, hd) in `group`'s frame. The group's matrix must be current.
  function solid(group, cx, cz, hw, hd) {
    const at = group.localToWorld(new THREE.Vector3(cx, 0, cz));
    boxes.push({ group, inv: group.matrixWorld.clone().invert(), x: at.x, z: at.z, reach: Math.hypot(hw, hd) + BODY + 0.1, cx, cz, hw, hd });
  }

  function pushOut(pos, x, z, r) {
    const dx = pos.x - x;
    const dz = pos.z - z;
    const d2 = dx * dx + dz * dz;
    if (d2 >= r * r) return;
    const d = Math.sqrt(d2) || 0.001;
    pos.x = x + (dx / d) * r;
    pos.z = z + (dz / d) * r;
  }

  // Moves `pos` out of anything solid, along the shallowest way out, so walking into a wall slides along it.
  function collide(pos) {
    for (let pass = 0; pass < 2; pass++) {
      for (const c of circles) pushOut(pos, c.x, c.z, c.r + BODY);
      for (const shop of shopList) pushOut(pos, shop.person.pos.x, shop.person.pos.z, 0.34 + BODY);
      for (const b of boxes) {
        if (Math.abs(pos.x - b.x) > b.reach || Math.abs(pos.z - b.z) > b.reach) continue;
        local.set(pos.x, 0, pos.z).applyMatrix4(b.inv);
        const px = b.hw + BODY - Math.abs(local.x - b.cx);
        const pz = b.hd + BODY - Math.abs(local.z - b.cz);
        if (px <= 0 || pz <= 0) continue;
        if (px < pz) local.x += (local.x < b.cx ? -1 : 1) * px;
        else local.z += (local.z < b.cz ? -1 : 1) * pz;
        local.y = 0;
        local.applyMatrix4(b.group.matrixWorld);
        pos.x = local.x;
        pos.z = local.z;
      }
    }
    const far = Math.hypot(pos.x, pos.z);
    const edge = bound - 0.9;
    if (far > edge && pos.z > 0 && Math.abs(pos.x) < 2.7) {
      // Out through the south gate: the road runs on to the end of the lane.
      pos.x = clamp(pos.x, -ROAD_HALF, ROAD_HALF);
      pos.z = Math.min(pos.z, bound + 14);
    } else if (far > edge) {
      pos.x *= edge / far;
      pos.z *= edge / far;
    }
  }

  // ---------- the land, sky and light (built once) ----------

  const sun = new THREE.DirectionalLight("#ffa868", 5);
  let fireflies = null;

  function buildWorld() {
    const rand = seeded(hashOf("hollowbrook"));

    const skyGeo = new THREE.SphereGeometry(420, 32, 18);
    const stops = [
      [-1, HORIZON],
      [0, HORIZON],
      [0.08, "#b9626a"],
      [0.22, "#6a4880"],
      [0.48, "#2a2356"],
      [1, "#0e0d26"],
    ].map(([at, color]) => [at, new THREE.Color(color)]);
    const skyPos = skyGeo.attributes.position;
    const skyColors = new Float32Array(skyPos.count * 3);
    const tint = new THREE.Color();
    for (let i = 0; i < skyPos.count; i++) {
      const up = skyPos.getY(i) / 420;
      let k = 1;
      while (k < stops.length - 1 && stops[k][0] < up) k += 1;
      const [a, ca] = stops[k - 1];
      const [b, cb] = stops[k];
      tint.lerpColors(ca, cb, clamp((up - a) / (b - a), 0, 1));
      tint.toArray(skyColors, i * 3);
    }
    skyGeo.setAttribute("color", new THREE.BufferAttribute(skyColors, 3));
    scene.add(
      new THREE.Mesh(skyGeo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false }))
    );

    const starPos = new Float32Array(260 * 3);
    for (let i = 0; i < 260; i++) {
      const up = 0.24 + rand() * 0.76;
      const around = rand() * TAU;
      const flat = Math.sqrt(1 - up * up);
      starPos.set([Math.cos(around) * flat * 400, up * 400, Math.sin(around) * flat * 400], i * 3);
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute("position", new THREE.BufferAttribute(starPos, 3));
    scene.add(
      new THREE.Points(
        starGeo,
        new THREE.PointsMaterial({ color: "#fff3d6", size: 1.7, sizeAttenuation: false, transparent: true, opacity: 0.8, fog: false, depthWrite: false })
      )
    );

    // The last of the sun, low on the horizon behind the key light.
    glowSprite(scene, "#ffb66e", 300, 0.85, -160, 14, -350);
    glowSprite(scene, "#fff0c8", 70, 0.9, -160, 10, -350);

    scene.add(new THREE.HemisphereLight("#8f86d8", "#4a372b", 3));
    sun.position.set(-18, 21, -39); // setting behind the shops, so shadows reach toward the viewer
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.left = -38;
    sun.shadow.camera.right = 38;
    sun.shadow.camera.top = 38;
    sun.shadow.camera.bottom = -38;
    sun.shadow.camera.near = 1;
    sun.shadow.camera.far = 140;
    sun.shadow.bias = -0.0006;
    sun.shadow.normalBias = 0.03;
    scene.add(sun);

    const ground = new THREE.Mesh(new THREE.CircleGeometry(430, 64).rotateX(-Math.PI / 2), lambert("#4b6638"));
    ground.receiveShadow = true;
    scene.add(ground);

    // Hills on the skyline; the fog turns them into silhouettes.
    const hillGeo = faceted(new THREE.ConeGeometry(1, 1, 7));
    for (let i = 0; i < 11; i++) {
      const around = (i / 11) * TAU + rand() * 0.4;
      const far = 115 + rand() * 45;
      const wide = 26 + rand() * 22;
      const tall = 9 + rand() * 11;
      part(scene, hillGeo, lambert("#3a4630"), wide, tall, wide, Math.cos(around) * far, tall / 2 - 0.5, Math.sin(around) * far, false);
    }

    // Pines in the country outside the town fence.
    const count = 60;
    const trunks = new THREE.InstancedMesh(faceted(new THREE.CylinderGeometry(0.16, 0.24, 1, 5)), lambert("#4a3424"), count);
    const boughs = new THREE.InstancedMesh(faceted(new THREE.ConeGeometry(1, 1, 6)), new THREE.MeshLambertMaterial({ color: "#ffffff" }), count * 2);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const green = new THREE.Color();
    for (let i = 0; i < count; i++) {
      let x = 0;
      let z = 0;
      do {
        const around = rand() * TAU;
        const far = 37 + Math.pow(rand(), 1.6) * 52;
        x = Math.cos(around) * far;
        z = Math.sin(around) * far;
      } while (z > 6 && Math.abs(x) < 24 + z * 0.75); // keep the wedge the camera looks in from clear
      const size = 0.9 + rand() * 1.1;
      m.compose(new THREE.Vector3(x, 0.6 * size, z), q, new THREE.Vector3(size, 1.2 * size, size));
      trunks.setMatrixAt(i, m);
      green.setHSL(0.3 + rand() * 0.06, 0.34, 0.2 + rand() * 0.08);
      m.compose(new THREE.Vector3(x, 2.1 * size, z), q, new THREE.Vector3(1.25 * size, 2.4 * size, 1.25 * size));
      boughs.setMatrixAt(i * 2, m);
      boughs.setColorAt(i * 2, green);
      m.compose(new THREE.Vector3(x, 3.3 * size, z), q, new THREE.Vector3(0.9 * size, 1.9 * size, 0.9 * size));
      boughs.setMatrixAt(i * 2 + 1, m);
      boughs.setColorAt(i * 2 + 1, green);
    }
    scene.add(trunks, boughs);

    // The well in the middle of the plaza, with a lantern under its roof.
    const well = new THREE.Group();
    const stone = lambert("#8d8478");
    const wood = lambert("#5a4130");
    const wall = new THREE.Mesh(faceted(new THREE.CylinderGeometry(1.05, 1.15, 0.85, 8)), stone);
    wall.position.y = 0.42;
    wall.castShadow = true;
    well.add(wall);
    const water = new THREE.Mesh(new THREE.CircleGeometry(0.85, 8).rotateX(-Math.PI / 2), lambert("#1c2a3a"));
    water.position.y = 0.86;
    well.add(water);
    part(well, box, wood, 0.14, 1.9, 0.14, -0.95, 1.35, 0);
    part(well, box, wood, 0.14, 1.9, 0.14, 0.95, 1.35, 0);
    part(well, pyramid, lambert("#6e4a35"), 1.9, 0.9, 1.5, 0, 2.7, 0);
    part(well, box, windowMat, 0.22, 0.28, 0.22, 0, 2.0, 0, false);
    glowSprite(well, "#ffb057", 2.6, 0.6, 0, 2.0, 0);
    const lantern = new THREE.PointLight("#ffb057", 16, 17, 2);
    lantern.position.set(0, 2.3, 0);
    well.add(lantern);
    well.position.set(WELL.x, 0, WELL.z);
    scene.add(well);

    const flyGeo = new THREE.BufferGeometry();
    const flyCount = 44;
    const base = new Float32Array(flyCount * 3);
    for (let i = 0; i < flyCount; i++) {
      base.set([(rand() - 0.5) * 48, 0.6 + rand() * 3.4, -16 + rand() * 34], i * 3);
    }
    flyGeo.setAttribute("position", new THREE.BufferAttribute(base.slice(), 3).setUsage(THREE.DynamicDrawUsage));
    const flies = new THREE.Points(
      flyGeo,
      new THREE.PointsMaterial({
        map: glow,
        color: "#ffe9a0",
        size: 0.5,
        transparent: true,
        opacity: 0.9,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        fog: false,
      })
    );
    flies.frustumCulled = false;
    scene.add(flies);
    fireflies = { base, attr: flyGeo.attributes.position, count: flyCount };
  }

  // ---------- the town (rebuilt whenever the cast changes) ----------

  const town = new THREE.Group();
  scene.add(town);
  const shops = new Map(); // lower-case name -> shop
  let shopList = [];
  let hitMeshes = [];
  let castSig = null;
  let selected = "";
  let thinking = "";

  const selRing = new THREE.Mesh(
    new THREE.RingGeometry(1.25, 1.4, 48).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: GOLD, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false })
  );
  selRing.visible = false;
  scene.add(selRing);

  // An open-fronted shop with its keeper inside, behind the counter.
  function buildShop(character, index, total, span) {
    const rand = seeded(hashOf(key(character.name)));
    const pick = (list) => list[Math.floor(rand() * list.length)];
    const wide = 4.5 + rand() * 0.5;
    const deep = 3.5 + rand() * 0.3;
    const tall = 2.8 + rand() * 0.3;
    const roofTall = 1.7 + rand() * 0.6;
    const side = rand() < 0.5 ? -1 : 1; // which end of the front the doorway is at
    const top = tall + roofTall;

    // On an arc along the north of the plaza, every front turned toward the viewer's side of it.
    const group = new THREE.Group();
    const angle = total > 1 ? (index / (total - 1) - 0.5) * span : 0;
    group.position.set(Math.sin(angle) * arc, 0, -Math.cos(angle) * arc);
    group.lookAt(0, 0, arc * 0.35); // local +Z faces the plaza
    town.add(group);
    group.updateMatrixWorld(true);
    const at = (x, z) => group.localToWorld(new THREE.Vector3(x, 0, z));
    const facing = group.getWorldDirection(new THREE.Vector3());
    const yaw = Math.atan2(facing.x, facing.z);

    // Floor, three walls, and a front left open under a timber beam.
    const timber = lambert("#4a3526");
    const wall = lambert(pick(WALLS));
    part(group, box, lambert("#857c70"), wide + 0.5, 0.06, deep + 0.5, 0, 0.03, 0, false).receiveShadow = true;
    part(group, box, wall, wide, tall, 0.2, 0, tall / 2, -deep / 2 + 0.1);
    solid(group, 0, -deep / 2 + 0.1, wide / 2, 0.1);
    for (const sx of [-1, 1]) {
      const x = sx * (wide / 2 - 0.1);
      part(group, box, wall, 0.2, tall, deep, x, tall / 2, 0);
      solid(group, x, 0, 0.1, deep / 2);
      part(group, box, timber, 0.26, tall, 0.26, x, tall / 2, deep / 2 - 0.1, false);
      part(group, box, windowMat, 0.06, 0.6, 0.7, sx * (wide / 2 + 0.01), tall * 0.58, -0.35, false);
      glowSprite(group, "#ffb057", 1.9, 0.38, sx * (wide / 2 + 0.25), tall * 0.58, -0.35);
    }
    part(group, box, timber, wide, 0.26, 0.26, 0, tall - 0.13, deep / 2 - 0.1, false);
    part(group, box, lambert(pick(AWNINGS)), wide - 0.3, 0.32, 0.06, 0, tall - 0.42, deep / 2 + 0.05, false);

    // The roof has a material of its own: it fades when the player comes close.
    const roofMat = new THREE.MeshLambertMaterial({ color: pick(ROOFS), transparent: true });
    part(group, pyramid, roofMat, (wide / 2 + 0.3) / Math.SQRT1_2, roofTall, (deep / 2 + 0.3) / Math.SQRT1_2, 0, tall + roofTall / 2, 0);
    const chimney = part(group, box, lambert("#7a7166"), 0.4, 1, 0.4, -side * wide * 0.26, tall + roofTall * 0.5, -deep * 0.18);

    // Inside: a counter across the front with a doorway at one end, and shelves of wares at the back.
    const gap = 1.25;
    const counterWide = wide - 0.4 - gap;
    const cx = (-side * gap) / 2; // the counter's middle
    const doorX = side * (wide / 2 - 0.2 - gap / 2);
    const counterZ = deep / 2 - 0.5;
    part(group, box, lambert("#6b4c34"), counterWide, 0.95, 0.5, cx, 0.475, counterZ);
    part(group, box, lambert("#8a6a48"), counterWide + 0.12, 0.08, 0.62, cx, 0.99, counterZ, false);
    solid(group, cx, counterZ, counterWide / 2, 0.25);
    for (const y of [1.25, 1.95]) {
      part(group, box, timber, wide - 1, 0.07, 0.34, 0, y, -deep / 2 + 0.37, false);
      for (let i = 0; i < 5; i++) {
        const size = 0.2 + rand() * 0.16;
        const x = ((i - 2) * (wide - 1.7)) / 4 + (rand() - 0.5) * 0.2;
        part(group, box, lambert(pick(GOODS)), size, size, size, x, y + 0.035 + size / 2, -deep / 2 + 0.37, false);
      }
    }
    glowSprite(group, "#ffb057", 3.4, 0.3, 0, tall * 0.6, deep / 2 - 0.3);
    let light = null;
    if (index < MAX_SHOP_LIGHTS) {
      light = new THREE.PointLight("#ffb45e", 12, 10, 2);
      light.position.set(0, tall - 0.6, 0.3);
      group.add(light);
    }

    // A barrel and a crate against the wall away from the doorway.
    const out = -side * (wide / 2 + 0.55);
    if (rand() < 0.8) {
      part(group, barrelGeo, lambert("#6b4c34"), 1, 1, 1, out, 0.43, deep / 2 - 0.6);
      solid(group, out, deep / 2 - 0.6, 0.3, 0.3);
    }
    if (rand() < 0.6) {
      part(group, box, lambert("#7a5a3c"), 0.62, 0.62, 0.62, out, 0.31, deep / 2 - 1.5);
      solid(group, out, deep / 2 - 1.5, 0.31, 0.31);
    }

    // The shop's sign: the character's emoji in a mood ring, on a pole above the roof.
    const sprite = new THREE.Sprite(
      new THREE.SpriteMaterial({ transparent: true, depthWrite: false, fog: false, toneMapped: false })
    );
    sprite.scale.setScalar(SPRITE_SIZE);
    sprite.position.set(0, top + 1.3, 0);
    group.add(sprite);
    part(group, box, timber, 0.07, 0.8, 0.07, 0, top + 0.3, 0, false);

    // A mood-coloured ring on the ground where a customer stands.
    const haloMat = new THREE.MeshBasicMaterial({ color: NEUTRAL, transparent: true, opacity: 0.7, depthWrite: false, toneMapped: false });
    const halo = new THREE.Mesh(haloGeo, haloMat);
    halo.position.set(cx, 0.07, deep / 2 + 1.3);
    group.add(halo);

    const hit = new THREE.Mesh(box, hitMat);
    hit.scale.set(wide + 0.8, top + 3.4, deep + 2.2);
    hit.position.set(0, (top + 3.4) / 2, 0.6);
    group.add(hit);

    const badge = document.createElement("canvas");
    badge.width = badge.height = BADGE_PX;
    const texture = new THREE.CanvasTexture(badge);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 4;
    sprite.material.map = texture;

    const name = h("span", "tag-name");
    const role = h("span", "tag-role");
    const price = h("span", "tag-price");
    const dots = h("span", "tag-dots");
    dots.append(h("i"), h("i"), h("i"));
    const plate = h("span", "tag-plate");
    plate.append(name, role);
    const tag = h("div", "tag");
    tag.append(dots, plate, price);

    // The keeper. Their looks carry on from the same seeded stream as the shop's.
    const fig = buildFigure(rand);
    const home = at(cx, counterZ - 0.85);
    fig.group.position.copy(home);
    fig.group.rotation.y = yaw;
    town.add(fig.group);

    const sayWho = h("b", "say-who");
    const sayText = h("span", "say-text");
    const say = h("div", "say");
    say.append(sayWho, sayText);
    const who = h("div", "who", character.name);
    labelLayer.append(tag, say, who);

    const anchor = sprite.getWorldPosition(new THREE.Vector3());
    const shop = {
      name: character.name,
      group,
      sprite,
      spriteY: sprite.position.y,
      badge,
      texture,
      halo,
      haloMat,
      light,
      roofMat,
      chimney,
      anchor, // where gossip arcs start and end
      labelAt: anchor.clone().setY(anchor.y + SPRITE_SIZE * 0.56),
      focus: new THREE.Vector3(group.position.x, 3.2, group.position.z),
      yaw, // the way the shopfront faces
      home, // behind the counter
      inside: at(doorX, counterZ - 0.85), // the keeper's way round the counter...
      door: at(doorX, deep / 2 + 0.9), // ...and out of the doorway
      front: at(cx, deep / 2 + 1.3), // where a customer stands
      guest: at(cx - side * 1.1, deep / 2 + 1.25), // where a villager who drops by stands
      tag,
      els: { name, role, price },
      phase: rand() * TAU,
      pulse: 0,
      lit: false,
      mood: null,
      emoji: null,
      fontSize: 0,
      tall: 3.9, // the tag's height in em, so it can stop short of the top bar
      person: {
        fig,
        pos: fig.group.position,
        yaw,
        face: yaw,
        state: "home", // home -> going -> chatting -> returning -> home
        path: [],
        visit: null, // {host, label} while calling on another shop
        guest: null, // the shop whose keeper is calling on this one
        until: 0,
        away: Infinity, // distance to the player, refreshed every frame
        pondering: false, // the bubble holds "…" while their answer is on its way
        sayUntil: 0,
        talkUntil: 0,
        head: new THREE.Vector3(),
        say: { el: say, who: sayWho, text: sayText, fontSize: 0, tall: 2.5 },
        who: { el: who, fontSize: 0, tall: 1.3 },
      },
    };
    hit.userData.shop = shop;
    hitMeshes.push(hit);
    return shop;
  }

  // Someone who keeps no shop: they stand about the square and wander it. They carry their sign
  // over their head and are talked to like any keeper, so the shop fields are all here, the
  // ones that are points kept up to date with where they are (see stepShops).
  function buildStroller(character, index, total) {
    const rand = seeded(hashOf(key(character.name)));
    const fig = buildFigure(rand);
    const angle = Math.PI * (0.15 + (0.7 * (index + 0.5)) / Math.max(1, total)) + Math.PI / 2; // round the south of the well
    const r = clamp(plaza * 0.62, 3.2, plaza - 1.5);
    const home = new THREE.Vector3(Math.cos(angle) * r, 0, -Math.sin(angle) * r);
    fig.group.position.copy(home);
    const yaw = Math.atan2(-home.x, -home.z); // facing the well
    fig.group.rotation.y = yaw;
    town.add(fig.group);

    const size = SPRITE_SIZE * 0.62;
    const spriteY = 3.25;
    const sprite = new THREE.Sprite(
      new THREE.SpriteMaterial({ transparent: true, depthWrite: false, fog: false, toneMapped: false })
    );
    sprite.scale.setScalar(size);
    sprite.position.set(0, spriteY, 0);
    fig.group.add(sprite);

    const haloMat = new THREE.MeshBasicMaterial({ color: NEUTRAL, transparent: true, opacity: 0.7, depthWrite: false, toneMapped: false });
    const halo = new THREE.Mesh(haloGeo, haloMat);
    halo.scale.setScalar(0.7);
    halo.position.y = 0.07;
    fig.group.add(halo);

    const hit = new THREE.Mesh(box, hitMat);
    hit.scale.set(1.4, spriteY + size, 1.4);
    hit.position.y = (spriteY + size) / 2;
    fig.group.add(hit);

    const badge = document.createElement("canvas");
    badge.width = badge.height = BADGE_PX;
    const texture = new THREE.CanvasTexture(badge);
    texture.colorSpace = THREE.SRGBColorSpace;
    sprite.material.map = texture;

    const name = h("span", "tag-name");
    const role = h("span", "tag-role");
    const price = h("span", "tag-price");
    const dots = h("span", "tag-dots");
    dots.append(h("i"), h("i"), h("i"));
    const plate = h("span", "tag-plate");
    plate.append(name, role);
    const tag = h("div", "tag tag-folk");
    tag.append(dots, plate, price);
    const sayWho = h("b", "say-who");
    const sayText = h("span", "say-text");
    const say = h("div", "say");
    say.append(sayWho, sayText);
    const who = h("div", "who", character.name);
    labelLayer.append(tag, say, who);

    const shop = {
      name: character.name,
      stroller: true,
      group: fig.group,
      sprite,
      spriteY,
      spriteSize: size,
      badge,
      texture,
      halo,
      haloMat,
      light: null,
      roofMat: new THREE.MeshBasicMaterial({ transparent: true }), // nothing to lift: never drawn
      chimney: new THREE.Object3D(),
      anchor: new THREE.Vector3(),
      labelAt: new THREE.Vector3(),
      focus: new THREE.Vector3(),
      yaw,
      home,
      inside: new THREE.Vector3(),
      door: new THREE.Vector3(),
      front: new THREE.Vector3(),
      guest: new THREE.Vector3(),
      tag,
      els: { name, role, price },
      phase: rand() * TAU,
      pulse: 0,
      lit: false,
      mood: null,
      emoji: null,
      fontSize: 0,
      tall: 3.2,
      wanderAt: performance.now() + 4000 + rand() * 9000,
      person: {
        fig,
        pos: fig.group.position,
        yaw,
        face: yaw,
        state: "home",
        path: [],
        visit: null,
        guest: null,
        until: 0,
        away: Infinity,
        pondering: false,
        sayUntil: 0,
        talkUntil: 0,
        head: new THREE.Vector3(),
        say: { el: say, who: sayWho, text: sayText, fontSize: 0, tall: 2.5 },
        who: { el: who, fontSize: 0, tall: 1.3 },
      },
    };
    syncStroller(shop);
    hit.userData.shop = shop;
    hitMeshes.push(hit);
    return shop;
  }

  // A stroller's points follow them about: their sign, where a customer or a visitor stands.
  function syncStroller(shop) {
    const pos = shop.person.pos;
    const out = shop.person.yaw;
    shop.anchor.set(pos.x, shop.spriteY, pos.z);
    shop.labelAt.set(pos.x, shop.spriteY + shop.spriteSize * 0.56, pos.z);
    shop.focus.set(pos.x, 2.2, pos.z);
    shop.inside.set(pos.x, 0, pos.z);
    shop.door.set(pos.x, 0, pos.z);
    shop.front.set(pos.x + Math.sin(out) * 1.3, 0, pos.z + Math.cos(out) * 1.3);
    shop.guest.set(pos.x + Math.sin(out + 0.9) * 1.2, 0, pos.z + Math.cos(out + 0.9) * 1.2);
  }

  // Now and then a stroller who is not busy ambles to another spot on the square.
  function stepWander(now) {
    if (reducedMotion) return;
    for (const shop of shopList) {
      if (!shop.stroller || now < shop.wanderAt) continue;
      const p = shop.person;
      const expected = shopList.some((other) => other.person.visit && other.person.visit.host === shop);
      shop.wanderAt = now + 7000 + Math.random() * 9000;
      if (p.state !== "home" || p.path.length || p.guest || expected || shop === near || key(shop.name) === thinking) continue;
      const a = Math.random() * TAU;
      const r = WELL.r + 1.6 + Math.random() * Math.max(0.5, plaza - WELL.r - 3);
      shop.home.set(Math.cos(a) * r, 0, Math.sin(a) * r);
      shop.yaw = Math.atan2(-shop.home.x, -shop.home.z); // once there, they stand facing the well
      p.path = [shop.home.clone()];
    }
  }

  // A plain house: nobody the player can talk to lives here, it is there to make a street.
  function buildHouse(rand, x, z, faceX, faceZ) {
    const pick = (list) => list[Math.floor(rand() * list.length)];
    const wide = 3.4 + rand() * 1.6;
    const deep = 3.2 + rand() * 1.2;
    const floors = rand() < 0.35 ? 2 : 1;
    const tall = floors * 2.2 + 0.5 + rand() * 0.4;
    const roofTall = 1.6 + rand() * 0.9;
    const base = 0.3;
    const pane = () => (rand() < 0.65 ? windowMat : lambert(DARK_PANE));

    const group = new THREE.Group();
    group.position.set(x, 0, z);
    group.lookAt(faceX, 0, faceZ);
    town.add(group);
    group.updateMatrixWorld(true);

    const timber = lambert("#4a3526");
    part(group, box, lambert("#857c70"), wide + 0.3, base, deep + 0.3, 0, base / 2, 0);
    part(group, box, lambert(pick(WALLS)), wide, tall, deep, 0, base + tall / 2, 0);
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        part(group, box, timber, 0.18, tall, 0.18, (sx * wide) / 2, base + tall / 2, (sz * deep) / 2, false);
      }
    }
    part(group, pyramid, lambert(pick(ROOFS)), (wide / 2 + 0.35) / Math.SQRT1_2, roofTall, (deep / 2 + 0.35) / Math.SQRT1_2, 0, base + tall + roofTall / 2, 0);
    part(group, box, lambert("#7a7166"), 0.4, 1, 0.4, wide * 0.22, base + tall + roofTall * 0.45, -deep * 0.15);

    const doorX = (rand() - 0.5) * (wide - 1.8);
    part(group, box, lambert("#3a281c"), 0.7, 1.4, 0.08, doorX, base + 0.7, deep / 2 + 0.03, false);
    for (let floor = 0; floor < floors; floor++) {
      const y = base + 1.5 + floor * 2.2;
      const wx = floor ? 0 : doorX > 0 ? -wide * 0.27 : wide * 0.27;
      const front = pane();
      part(group, box, front, 0.62, 0.62, 0.06, wx, y, deep / 2 + 0.03, false);
      if (front === windowMat) glowSprite(group, "#ffb057", 2.1, 0.4, wx, y, deep / 2 + 0.25);
      part(group, box, pane(), 0.06, 0.56, 0.6, wide / 2 + 0.03, y, 0, false);
      part(group, box, pane(), 0.06, 0.56, 0.6, -wide / 2 - 0.03, y, 0, false);
    }
    solid(group, 0, 0, wide / 2 + 0.1, deep / 2 + 0.1);
  }

  // A strip of worn ground from one point to another.
  function lane(x1, z1, x2, z2, width) {
    const mesh = part(town, box, lambert("#75634f"), width, 0.04, Math.hypot(x2 - x1, z2 - z1), (x1 + x2) / 2, 0.012, (z1 + z2) / 2, false);
    mesh.rotation.y = Math.atan2(x2 - x1, z2 - z1);
    mesh.receiveShadow = true;
  }

  function lamp(x, z, lit) {
    const post = new THREE.Group();
    post.position.set(x, 0, z);
    post.lookAt(0, 0, 0);
    const iron = lambert("#33271f");
    part(post, box, iron, 0.14, 2.7, 0.14, 0, 1.35, 0);
    part(post, box, iron, 0.1, 0.1, 0.55, 0, 2.62, 0.22, false);
    part(post, box, windowMat, 0.24, 0.3, 0.24, 0, 2.38, 0.45, false);
    glowSprite(post, "#ffb057", 2.4, 0.6, 0, 2.38, 0.45);
    if (lit) {
      const light = new THREE.PointLight("#ffb057", 14, 15, 2);
      light.position.set(0, 2.38, 0.45);
      post.add(light);
    }
    town.add(post);
    circles.push({ x, z, r: 0.2 });
  }

  function tree(x, z, size) {
    part(town, trunkGeo, lambert("#4a3424"), size, 1.7 * size, size, x, 0.85 * size, z);
    part(town, canopyGeo, lambert("#3f5a2c"), 1.5 * size, 1.3 * size, 1.5 * size, x, 2.4 * size, z);
    part(town, canopyGeo, lambert("#4a6a33"), size, 0.95 * size, size, x + 0.5 * size, 3.2 * size, z - 0.2 * size);
    circles.push({ x, z, r: 0.4 * size });
  }

  // A rail fence round the edge of town, open at the south where the road comes in.
  function fence() {
    const segments = 60;
    const mesh = new THREE.InstancedMesh(box, lambert("#5a4130"), segments * 3);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const at = new THREE.Vector3();
    const size = new THREE.Vector3();
    const length = (TAU * bound) / segments;
    let count = 0;
    for (let i = 0; i < segments; i++) {
      const a = ((i + 0.5) / segments) * TAU; // from north, clockwise
      if (Math.abs(a - Math.PI) < 0.12) continue;
      q.setFromAxisAngle(up, -a);
      for (const y of [0.42, 0.8]) {
        m.compose(at.set(Math.sin(a) * bound, y, -Math.cos(a) * bound), q, size.set(length, 0.09, 0.07));
        mesh.setMatrixAt(count++, m);
      }
      const b = (i / segments) * TAU;
      m.compose(at.set(Math.sin(b) * bound, 0.5, -Math.cos(b) * bound), q, size.set(0.15, 1, 0.15));
      mesh.setMatrixAt(count++, m);
    }
    mesh.count = count;
    mesh.castShadow = true;
    town.add(mesh);
  }

  // The emoji inside a mood-coloured ring. Banned goes grey with an X struck through it.
  function drawBadge(shop) {
    const ctx = shop.badge.getContext("2d");
    const mid = BADGE_PX / 2;
    const banned = shop.mood === "banned";
    const color = MOOD[shop.mood] || NEUTRAL;
    ctx.clearRect(0, 0, BADGE_PX, BADGE_PX);

    ctx.beginPath();
    ctx.arc(mid, mid, 102, 0, TAU);
    ctx.fillStyle = "rgba(24, 16, 11, 0.84)";
    ctx.fill();
    ctx.save();
    ctx.shadowColor = color;
    ctx.shadowBlur = 16;
    ctx.lineWidth = 13;
    ctx.strokeStyle = color;
    ctx.stroke();
    ctx.restore();

    const face = document.createElement("canvas");
    face.width = face.height = BADGE_PX;
    const fctx = face.getContext("2d");
    fctx.font = `124px ${EMOJI_FONT}`;
    fctx.textAlign = "center";
    fctx.textBaseline = "middle";
    fctx.fillStyle = "#f3e6cc";
    fctx.fillText(shop.emoji || "❔", mid, mid + 8);
    if (banned) {
      const image = fctx.getImageData(0, 0, BADGE_PX, BADGE_PX);
      const px = image.data;
      for (let i = 0; i < px.length; i += 4) {
        const grey = 0.3 * px[i] + 0.59 * px[i + 1] + 0.11 * px[i + 2];
        px[i] = px[i + 1] = px[i + 2] = grey;
        px[i + 3] *= 0.7;
      }
      fctx.putImageData(image, 0, 0);
    }
    ctx.drawImage(face, 0, 0);

    if (banned) {
      ctx.lineCap = "round";
      for (const [width, stroke] of [[30, "#1a120c"], [17, "#cdc6bb"]]) {
        ctx.lineWidth = width;
        ctx.strokeStyle = stroke;
        ctx.beginPath();
        ctx.moveTo(66, 66);
        ctx.lineTo(190, 190);
        ctx.moveTo(190, 66);
        ctx.lineTo(66, 190);
        ctx.stroke();
      }
    }
    shop.texture.needsUpdate = true;
  }

  function applyCharacter(shop, c) {
    const mood = key(c.mood);
    const emoji = String(c.emoji || "❔");
    if (mood !== shop.mood || emoji !== shop.emoji) {
      shop.mood = mood;
      shop.emoji = emoji;
      shop.haloMat.color.set(MOOD[mood] || NEUTRAL);
      drawBadge(shop);
    }
    shop.els.name.textContent = c.name;
    shop.els.role.textContent = c.role || "";
    shop.els.price.textContent = c.priceText || "";
    shop.els.price.className = `tag-price ${c.priceTone || ""}`;
    shop.tag.className = `tag ${mood in MOOD ? `mood-${mood}` : ""}`;
    shop.tag.classList.toggle("is-selected", key(shop.name) === selected);
    shop.tag.classList.toggle("is-thinking", key(shop.name) === thinking);
    shop.tag.classList.toggle("is-lit", shop.lit);
    shop.tag.classList.toggle("is-hover", shop === hovered);
  }

  function clearTown() {
    clearHops();
    setNear(null);
    player.auto = null;
    chosen = null;
    courier = null;
    expulsion = null; // its crowd is about to be torn down
    hovered = null;
    for (const shop of shopList) {
      shop.texture.dispose();
      shop.sprite.material.dispose();
      shop.haloMat.dispose();
      shop.roofMat.dispose();
      shop.tag.remove();
      shop.person.say.el.remove();
      shop.person.who.el.remove();
    }
    for (const child of [...town.children]) {
      child.traverse((node) => {
        if (node.isSprite && node.material.map === glow) node.material.dispose();
        if (node.isInstancedMesh) node.dispose();
      });
      town.remove(child);
    }
    shops.clear();
    shopList = [];
    hitMeshes = [];
    circles = [WELL];
    boxes = [];
  }

  function buildTown(everyone) {
    clearTown();
    // Keepers get a shop on the arc; townsfolk keep none and wander the square.
    const cast = everyone.filter((c) => !c.townsfolk);
    const folk = everyone.filter((c) => c.townsfolk);
    const n = cast.length;
    arc = Math.max(13, ((n - 1) * PITCH) / SPAN);
    const span = n > 1 ? Math.min(SPAN, ((n - 1) * PITCH) / arc) : 0;
    half = Math.max(6, Math.sin(span / 2) * arc);
    plaza = clamp(arc * 0.52, 7, 11);
    bound = arc + 12.5;
    // The streets depend on how many shops there are, never on whose they are.
    const rand = seeded(hashOf("hollowbrook") + n);

    const square = new THREE.Mesh(squareGeo, lambert("#7d6a56"));
    square.scale.set(plaza, 1, plaza);
    square.position.y = 0.04;
    square.receiveShadow = true;
    town.add(square);

    cast.forEach((character, index) => {
      const shop = buildShop(character, index, n, span);
      shops.set(key(character.name), shop);
      shopList.push(shop);
      const reach = Math.hypot(shop.front.x, shop.front.z) || 1;
      lane((shop.front.x / reach) * (plaza - 1), (shop.front.z / reach) * (plaza - 1), shop.front.x, shop.front.z, 2.2);
    });

    // A row of houses behind the shops, more closing in the east and west of the plaza...
    for (let j = 0; j <= n; j++) {
      const a = (j / Math.max(1, n) - 0.5) * (span + PITCH / arc);
      const far = arc + 7.8 + rand() * 0.9;
      buildHouse(rand, Math.sin(a) * far, -Math.cos(a) * far, 0, arc * 0.35);
    }
    for (const sx of [-1, 1]) {
      for (let j = 0; j < 2; j++) {
        const a = sx * (span / 2 + 0.44 + j * 0.42);
        const far = arc + 1 + rand() * 1.2;
        buildHouse(rand, Math.sin(a) * far, -Math.cos(a) * far, 0, 0);
      }
      // ...and three on each side of the road in from the south gate.
      for (let j = 0; j < 3; j++) {
        const z = plaza + 4.2 + j * 5.4;
        buildHouse(rand, sx * (6.2 + rand() * 1.3), z, 0, z);
      }
    }

    lane(0, plaza - 1, 0, bound + 16, 3.6);
    const stone = lambert("#8d8478");
    for (const sx of [-1, 1]) {
      part(town, box, stone, 1.1, 3.8, 1.1, sx * 2.7, 1.9, bound);
      part(town, pyramid, lambert("#6e4a35"), 1.1, 0.7, 1.1, sx * 2.7, 4.15, bound);
      part(town, box, windowMat, 0.22, 0.3, 0.22, sx * 2.7, 2.4, bound - 0.66, false);
      glowSprite(town, "#ffb057", 2.4, 0.55, sx * 2.7, 2.4, bound - 0.8);
      circles.push({ x: sx * 2.7, z: bound, r: 0.8 });
      lamp(sx * 2.4, plaza + 12.3, false);
      tree(sx * (plaza + 2.6), plaza * 0.55, 1 + rand() * 0.25);
    }
    part(town, box, lambert("#5a4130"), 6.6, 0.45, 0.6, 0, 3.5, bound);
    fence();
    // Lamps round the plaza. Only the two on the south side cast real light: the shops light the north.
    for (const a of [0.55, 1.5, 2.55]) {
      for (const sx of [-1, 1]) {
        lamp(Math.sin(a) * (plaza + 0.7) * sx, -Math.cos(a) * (plaza + 0.7), a > 2);
      }
    }

    folk.forEach((character, index) => {
      const shop = buildStroller(character, index, folk.length);
      shops.set(key(character.name), shop);
      shopList.push(shop);
    });

    collide(player.pos);
    renderer.shadowMap.needsUpdate = true;
  }

  // ---------- the player ----------

  const player = {
    fig: buildFigure(seeded(hashOf("traveller")), {
      skin: "#e8b98f",
      tunic: "#2f7f8f",
      trousers: "#3a2f28",
      hair: "#5a3a22",
      top: "hat",
      apron: false,
      beard: false,
    }),
    yaw: Math.PI,
    face: Math.PI,
    auto: null, // {shop, until, slip}: walking over to that shop's keeper by itself, after a click
    talkUntil: 0,
    head: new THREE.Vector3(),
    label: { fontSize: 0 },
  };
  player.pos = player.fig.group.position;
  player.fig.group.visible = false; // until there is a town to stand in
  // A gold ring at the feet tells the player apart from the townsfolk.
  const playerRing = new THREE.Mesh(
    new THREE.RingGeometry(0.5, 0.62, 32).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: GOLD, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false })
  );
  playerRing.position.y = 0.09;
  player.fig.group.add(playerRing);
  scene.add(player.fig.group);

  // The player's marker. Under it: how to talk to whoever is in reach, or how to get back to walking.
  const you = h("div", "you");
  const youHint = h("span", "you-hint");
  const youEsc = h("span", "you-esc");
  youEsc.append(h("kbd", null, "Esc"), " to walk");
  you.append(h("span", "you-name", "You"), youHint, youEsc);
  you.style.visibility = "hidden";
  labelLayer.append(you);

  let near = null; // the shop whose keeper the player is standing with
  let nearbySig = null; // who handlers.onNearby last heard about
  let chosen = null; // the one the player picked by name, who is not swapped for someone closer

  function setNear(shop) {
    if (shop === near) return;
    near = shop;
    youHint.replaceChildren();
    if (shop) youHint.append(h("kbd", null, "E"), " talk to ", h("b", null, shop.name));
    you.classList.toggle("is-near", Boolean(shop));
    if (shop && handlers.onApproach) handlers.onApproach(shop.name);
  }

  const held = { up: false, down: false, left: false, right: false, run: false };
  const MOVE = { KeyW: "up", ArrowUp: "up", KeyS: "down", ArrowDown: "down", KeyA: "left", ArrowLeft: "left", KeyD: "right", ArrowRight: "right" };

  const down = new Set(); // the walking keys that are physically down
  const stale = new Set(); // ...and those still down from before a text box took the keyboard

  // Lets go of every walking key. With `swallow`, keys still down are remembered so that their
  // auto-repeat is dropped instead of being typed into the text box that has just taken focus.
  function release(swallow) {
    if (swallow) for (const code of down) stale.add(code);
    down.clear();
    for (const name of Object.keys(held)) held[name] = false;
  }

  window.addEventListener("keydown", (ev) => {
    if (stale.has(ev.code)) {
      if (ev.repeat) {
        ev.preventDefault();
        return;
      }
      stale.delete(ev.code); // a fresh press: its keyup was missed
    }
    if (ev.metaKey || ev.ctrlKey || ev.altKey) {
      release(false); // macOS sends no keyup for a key let go while Cmd is down, so none may stay held
      return;
    }
    if (typing()) return;
    held.run = ev.shiftKey;
    if (ev.code in MOVE) {
      down.add(ev.code);
      held[MOVE[ev.code]] = true;
      ev.preventDefault();
      if (!ev.repeat && handlers.onWalk) handlers.onWalk();
      return;
    }
    const onButton = document.activeElement && document.activeElement.tagName === "BUTTON";
    if (near && !expulsion && !ev.repeat && (ev.code === "KeyE" || (ev.code === "Enter" && !onButton))) {
      ev.preventDefault(); // or the key would be typed into the chat box it is about to open
      if (handlers.onTalk) handlers.onTalk(near.name);
    }
  });
  window.addEventListener("keyup", (ev) => {
    held.run = ev.shiftKey;
    stale.delete(ev.code);
    down.delete(ev.code);
    // W and the up arrow steer the same way: the direction is let go when neither is down.
    if (ev.code in MOVE) held[MOVE[ev.code]] = [...down].some((code) => MOVE[code] === MOVE[ev.code]);
  });
  window.addEventListener("focusin", () => {
    if (typing()) release(true);
  });
  window.addEventListener("blur", () => {
    release(false);
    stale.clear();
  });

  const fwd = new THREE.Vector3();
  const move = new THREE.Vector3();

  function stepPlayer(now, dt) {
    if (!shopList.length) return;
    const p = player.pos;
    const ax = (held.right ? 1 : 0) - (held.left ? 1 : 0);
    const az = (held.up ? 1 : 0) - (held.down ? 1 : 0);
    let speed = 0;
    if (expulsion) {
      // In the town's hands: the keys do nothing. On the march, the player goes where they are taken.
      player.auto = null;
      const to = expulsion.phase === "marching" ? expulsion.route[0] : null;
      if (to) {
        move.set(to.x - p.x, 0, to.z - p.z);
        const left = move.length();
        if (left < 0.4) {
          expulsion.route.shift();
        } else {
          move.divideScalar(left);
          if (expulsion.slip > 0) {
            expulsion.slip -= dt;
            move.set(move.x - move.z * 0.9, 0, move.z + move.x * 0.9).normalize();
          }
          speed = MARCH;
        }
      }
    } else if (ax || az) {
      // Keys steer relative to where the camera is looking.
      player.auto = null;
      camera.getWorldDirection(fwd);
      fwd.y = 0;
      fwd.normalize();
      move.set(fwd.x * az - fwd.z * ax, 0, fwd.z * az + fwd.x * ax).normalize();
      speed = held.run ? RUN : WALK;
      if (!follow) startFollow(800);
    } else if (player.auto) {
      // To the customer's spot at their counter, or to wherever they are if they have stepped out.
      const auto = player.auto;
      const atHome = auto.shop.person.state === "home";
      const to = atHome ? auto.shop.front : auto.shop.person.pos;
      move.set(to.x - p.x, 0, to.z - p.z);
      const left = move.length();
      if (left < (atHome ? 0.3 : 1.8) || now > auto.until) {
        player.auto = null;
      } else {
        move.divideScalar(left);
        if (auto.slip > 0) {
          // Held up by something: lean sideways for a moment to get round it.
          auto.slip -= dt;
          move.set(move.x - move.z * 0.9, 0, move.z + move.x * 0.9).normalize();
        }
        speed = WALK * 1.35;
      }
    }

    if (speed) {
      const fromX = p.x;
      const fromZ = p.z;
      p.x += move.x * speed * dt;
      p.z += move.z * speed * dt;
      collide(p);
      const went = Math.hypot(p.x - fromX, p.z - fromZ);
      if (player.auto && went < speed * dt * 0.4) player.auto.slip = 0.5;
      if (expulsion && went < speed * dt * 0.4) expulsion.slip = 0.5;
      speed = Math.min(speed, went / Math.max(dt, 0.001)); // the legs follow the ground actually covered
      player.face = Math.atan2(move.x, move.z);
    } else if (near) {
      player.face = Math.atan2(near.person.pos.x - p.x, near.person.pos.z - p.z);
    }
    player.yaw += turn(player.face - player.yaw) * Math.min(1, dt * 12);
    player.fig.group.rotation.y = player.yaw;
    poseFigure(player.fig, now / 1000, dt, speed, now < player.talkUntil);
    player.head.set(p.x, 2.25, p.z);
  }

  // ---------- the townsfolk ----------

  let ties = []; // [{a, b, label}] from the graph: the only pairs who call on each other
  let errands = []; // visits the last piece of gossip asks for, in order
  let courier = null; // whoever is out on one of them now: the next waits for them
  let nextVisit = 0;

  // Puts words over a villager's head. `text` is only ever a line the API returned or a tie from the graph.
  function speak(shop, who, text, ms) {
    const p = shop.person;
    const now = performance.now();
    const line = String(text);
    p.say.who.textContent = who;
    p.say.text.textContent = line.length > 150 ? `${line.slice(0, 149)}…` : line;
    p.pondering = false;
    p.sayUntil = now + ms;
    p.talkUntil = Math.max(p.talkUntil, now + Math.min(ms, 4000));
  }

  // The keeper of `a` walks round their counter, out of the door and over to `b`'s shop.
  function startVisit(a, b, label) {
    const p = a.person;
    p.state = "going";
    p.visit = { host: b, label };
    p.path = [a.inside.clone(), a.door.clone(), b.guest.clone()];
  }

  function arrive(shop, now) {
    const p = shop.person;
    if (p.mob) {
      // Caught up with the player: from here they keep to their place round them.
      if (p.state === "mobbing") p.state = "holding";
      return;
    }
    if (p.state === "confronting") {
      // Face to face with the player: say what their own decision said, then (maybe) march them off.
      p.state = "arresting";
      p.until = now + CONFRONT_MS;
      speak(shop, shop.name, p.confront.line, CONFRONT_MS);
    } else if (p.state === "going") {
      const host = p.visit.host;
      p.state = "chatting";
      p.until = now + CHAT_MS;
      host.person.guest = shop;
      host.person.talkUntil = Math.max(host.person.talkUntil, now + CHAT_MS);
      speak(shop, `${shop.name} → ${host.name}`, p.visit.label || "…", CHAT_MS);
    } else {
      p.state = "home";
      p.visit = null;
      p.dismissed = false;
    }
  }

  // The player is marched back to where they first came in, on the road from the south gate.
  function runOutOfTown() {
    player.auto = null;
    chosen = null;
    setNear(null);
    player.pos.set(0, 0, plaza + 6);
    startFollow(900);
  }

  // ---------- the town throws the player out ----------

  let expulsion = null; // {mob: [shop], phase: "gathering" | "telling" | "marching", until, route, slip}

  // Where the i-th of n mob members stands round the player: spread over the north side of
  // them, so the way south to the gate stays open and the crowd walks them towards it.
  function mobSlot(i, n) {
    const a = n === 1 ? 0 : -1.9 + (3.8 * i) / (n - 1);
    return { x: Math.sin(a) * 1.5, z: -Math.cos(a) * 1.5 };
  }

  function stepExpulsion(now) {
    const ex = expulsion;
    if (!ex) return;
    if (ex.phase === "gathering") {
      if (now < ex.until && ex.mob.some((shop) => shop.person.state !== "holding")) return;
      // All round the player: each says the line their own decision returned, one after another.
      ex.phase = "telling";
      ex.mob.forEach((shop, i) => {
        shop.person.mob.tellAt = now + i * TELL_GAP;
      });
      ex.until = now + (ex.mob.length - 1) * TELL_GAP + TELL_MS;
    } else if (ex.phase === "telling") {
      for (const shop of ex.mob) {
        const m = shop.person.mob;
        if (m.tellAt && now >= m.tellAt) {
          m.tellAt = 0;
          speak(shop, shop.name, m.line, Math.max(TELL_MS, ex.until - now + 2500));
        }
      }
      if (now < ex.until) return;
      // Down to the road, then along it and out through the gate.
      ex.phase = "marching";
      ex.until = now + MARCH_MS;
      ex.route = [new THREE.Vector3(0, 0, Math.max(plaza + 1, player.pos.z)), new THREE.Vector3(0, 0, bound + 5)];
      setNear(null);
      chosen = null;
    } else if (ex.phase === "marching") {
      if (ex.route.length && now < ex.until) return;
      player.pos.set(0, 0, bound + 5); // a stalled march still ends outside the gate
      expulsion = null;
      for (const shop of ex.mob) {
        shop.person.mob = null;
        shop.person.dismissed = true;
        goHome(shop);
      }
      if (handlers.onExpelled) handlers.onExpelled(ex.mob.map((shop) => shop.name));
    }
  }

  function goHome(shop) {
    const p = shop.person;
    if (p.visit && p.visit.host.person.guest === shop) p.visit.host.person.guest = null;
    p.state = "returning";
    p.path = [shop.door.clone(), shop.inside.clone(), shop.home.clone()];
  }

  function stepVisits(now) {
    if (reducedMotion || !shopList.length) return;
    if (courier) {
      // One hop at a time: the next teller sets off only once this one has been and said it.
      if (courier.person.state === "going" || courier.person.state === "chatting") return;
      courier = null;
    }
    if (errands.length) {
      const next = errands[0];
      const ready = next.a.person.state === "home" && next.b.person.state === "home";
      if (now >= next.at && (ready || now > next.at + 30000)) {
        errands.shift();
        if (next.a.person.state === "home") {
          startVisit(next.a, next.b, next.label);
          courier = next.a;
        }
      }
      return;
    }
    if (now < nextVisit || !ties.length) return;
    nextVisit = now + 11000 + Math.random() * 8000;
    const tie = ties[Math.floor(Math.random() * ties.length)];
    let a = shops.get(key(tie.a));
    let b = shops.get(key(tie.b));
    if (!a || !b || a === b) return;
    if (Math.random() < 0.5) [a, b] = [b, a];
    const expected = (shop) => shopList.some((other) => other.person.visit && other.person.visit.host === shop);
    const idle = (shop) =>
      shop.person.state === "home" && !expected(shop) && shop !== near && key(shop.name) !== thinking && now > shop.person.sayUntil;
    if (idle(a) && idle(b)) startVisit(a, b, tie.label);
  }

  // Tells app.js who is within NEARBY of the player, closest first, whenever that changes.
  // Someone already listed stays until a step past the edge, so a chip does not flicker in and out.
  function reportNearby() {
    if (!handlers.onNearby) return;
    const listed = new Set(nearbySig ? nearbySig.split("|") : []);
    const names = shopList
      .filter((shop) => shop.person.away < NEARBY + (listed.has(key(shop.name)) ? 1.5 : 0))
      .sort((a, b) => a.person.away - b.person.away)
      .map((shop) => shop.name);
    const sig = names.map(key).join("|");
    if (sig === nearbySig) return;
    nearbySig = sig;
    handlers.onNearby(names);
  }

  function stepPeople(now, dt) {
    const t = now / 1000;
    const me = player.pos;

    // Who the player is standing with: whoever they walked up to, for as long as they stay in
    // reach (so a villager dropping by does not take over the conversation), else the closest.
    // A keeper at their own counter wins over someone who is only calling there.
    let keeper = null; // the closest one in reach who is at their own counter
    let caller = null; // the closest one in reach who is out of their shop
    for (const shop of shopList) {
      const p = shop.person;
      p.away = Math.hypot(p.pos.x - me.x, p.pos.z - me.z);
      if (p.away >= NEAR) continue;
      if (p.state === "home") {
        if (!keeper || p.away < keeper.person.away) keeper = shop;
      } else if (!caller || p.away < caller.person.away) {
        caller = shop;
      }
    }
    reportNearby();
    const picked = player.auto ? player.auto.shop : null;
    if (expulsion) {
      setNear(null); // in the town's hands, nobody is there to talk to
    } else if (picked) {
      // On the way to someone the player picked: nobody passed on the way takes over.
      if (picked.person.away < NEAR) setNear(picked);
      else if (near && near.person.away > NEAR + 0.7) setNear(null);
    } else if (!near || near.person.away > NEAR + 0.7) {
      chosen = null;
      setNear(keeper || caller);
    } else if (keeper && near !== chosen && near.person.state !== "home") {
      setNear(keeper); // passed a caller on the way up to the counter: it is the keeper they came for
    }

    for (const shop of shopList) {
      const p = shop.person;
      // The player is talking to them: stay put. Someone coming for the player keeps coming.
      // A crowd that has just put the player out does not stop for them on the way home.
      const busy = (shop === near || key(shop.name) === thinking) && p.state !== "confronting" && !p.mob && !p.dismissed;
      if (p.mob) {
        // Keep to their place round the player, wherever the player is now.
        const slot = mobSlot(p.mob.index, p.mob.count);
        const tx = me.x + slot.x;
        const tz = me.z + slot.z;
        if (!p.path.length && Math.hypot(tx - p.pos.x, tz - p.pos.z) > 0.15) p.path.push(new THREE.Vector3());
        if (p.path.length) p.path[p.path.length - 1].set(tx, 0, tz);
      }
      if (p.state === "confronting" && p.path.length === 1) {
        // Head for wherever the player is now, stopping an arm's length short.
        const gap = Math.hypot(me.x - p.pos.x, me.z - p.pos.z) || 1;
        const stop = Math.max(0, gap - 1.4) / gap;
        p.path[0].set(p.pos.x + (me.x - p.pos.x) * stop, 0, p.pos.z + (me.z - p.pos.z) * stop);
      }
      let speed = 0;
      if (p.path.length && !busy) {
        const to = p.path[0];
        const dx = to.x - p.pos.x;
        const dz = to.z - p.pos.z;
        const left = Math.hypot(dx, dz);
        const step = STROLL * dt;
        if (left <= step) {
          p.pos.set(to.x, 0, to.z);
          p.path.shift();
          if (!p.path.length) arrive(shop, now);
        } else {
          p.pos.x += (dx / left) * step;
          p.pos.z += (dz / left) * step;
          p.face = Math.atan2(dx, dz);
          speed = STROLL;
        }
      } else if (p.state === "chatting" && now > p.until) {
        goHome(shop);
      } else if (p.state === "arresting" && now > p.until) {
        if (p.confront.sendBack) runOutOfTown();
        p.confront = null;
        goHome(shop);
      }

      if (!speed) {
        const other = p.state === "chatting" ? p.visit.host : p.guest;
        if (p.mob || p.state === "arresting" || shop === near || (!other && p.state === "home" && p.away < 6)) {
          // Turn to the player; someone who has banned them turns their back instead.
          p.face = Math.atan2(me.x - p.pos.x, me.z - p.pos.z) + (shop.mood === "banned" && !p.mob ? Math.PI : 0);
        } else if (other) {
          p.face = Math.atan2(other.person.pos.x - p.pos.x, other.person.pos.z - p.pos.z);
        } else if (p.state === "home") {
          p.face = shop.yaw;
        }
      }
      p.yaw += turn(p.face - p.yaw) * Math.min(1, dt * 8);
      p.fig.group.rotation.y = p.yaw;
      poseFigure(p.fig, t + shop.phase, dt, speed, now < p.talkUntil);
      p.head.set(p.pos.x, 2.2, p.pos.z);
    }
  }

  // ---------- camera ----------

  let focusNames = []; // empty = the whole town
  let fly = null;
  let follow = false; // riding behind the player, rather than framing the town or a piece of gossip
  let dragging = false;
  let userMoved = false;
  let resumeAt = 0;

  // Distance at which a sphere of `radius` fits the free part of the screen.
  function fit(radius, tallness) {
    const tanV = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const area = free || { w: W, h: H };
    return clamp(Math.max((radius * H) / (tanV * area.w), (tallness * radius * H) / (tanV * area.h)), 12, 92);
  }

  // Every pose looks at the shopfronts from the plaza. Empty `names` frames the whole town.
  function poseFor(names) {
    const points = names.map((n) => shops.get(key(n))).filter(Boolean).map((s) => s.focus);
    const target = new THREE.Vector3(0, 2.5, -arc * 0.3);
    let radius = half + 6.5;
    let lift = 0.46;
    let tallness = 0.62;

    if (points.length) {
      target.set(0, 0, 0);
      for (const p of points) target.add(p);
      target.divideScalar(points.length);
      // Close enough to read a face, wide enough to keep the neighbours and the arc label in view.
      radius = Math.min(radius, (points.length > 1 ? 6.5 : 8.5) + Math.max(...points.map((p) => p.distanceTo(target))));
      lift = 0.34;
      tallness = 1.05;
    }
    const dir = new THREE.Vector3(-target.x * 0.02, 0, 1).normalize(); // turned a touch toward the middle

    const distance = fit(radius, tallness);
    const position = target.clone().addScaledVector(dir, distance * Math.cos(lift));
    position.y += distance * Math.sin(lift);
    return { target, position };
  }

  // Behind and above the player, looking north toward the shops.
  function followPose() {
    const target = new THREE.Vector3(player.pos.x, 1.5, player.pos.z);
    const position = target.clone();
    position.z += FOLLOW.distance * Math.cos(FOLLOW.lift);
    position.y += FOLLOW.distance * Math.sin(FOLLOW.lift);
    return { target, position };
  }

  function flyTo(pose, ms) {
    if (reducedMotion || ms <= 0) {
      camera.position.copy(pose.position);
      controls.target.copy(pose.target);
      fly = null;
      return;
    }
    fly = {
      fromPos: camera.position.clone(),
      fromTarget: controls.target.clone(),
      toPos: pose.position,
      toTarget: pose.target,
      start: performance.now(),
      ms,
      chase: false, // true while the destination is the player, who may still be walking
    };
  }

  function startFollow(ms) {
    follow = true;
    userMoved = false;
    flyTo(followPose(), ms);
    if (fly) fly.chase = true;
  }

  function focus(names, ms = FLY_MS) {
    focusNames = (names || []).filter((n) => shops.has(key(n)));
    follow = false;
    userMoved = false;
    flyTo(poseFor(focusNames), ms);
  }

  function stepCamera(now, dt) {
    // Behind the player the target rides lower on the screen, which leaves the shop signs room above.
    const want = follow ? 0.68 : 0.58;
    if (Math.abs(want - drop) > 0.002) {
      drop += (want - drop) * Math.min(1, dt * 4);
      applyViewOffset();
    }
    if (fly) {
      if (fly.chase) {
        const pose = followPose();
        fly.toPos = pose.position;
        fly.toTarget = pose.target;
      }
      const t = clamp((now - fly.start) / fly.ms, 0, 1);
      const k = ease(t);
      camera.position.lerpVectors(fly.fromPos, fly.toPos, k);
      controls.target.lerpVectors(fly.fromTarget, fly.toTarget, k);
      if (t >= 1) {
        fly = null;
        resumeAt = now + 1200;
      }
    } else if (follow) {
      // Carry the camera along with the player, keeping whatever angle and zoom the user chose.
      scratch.set(player.pos.x, 1.5, player.pos.z).sub(controls.target).multiplyScalar(1 - Math.exp(-dt * 9));
      controls.target.add(scratch);
      camera.position.add(scratch);
    }
  }

  controls.addEventListener("start", () => {
    dragging = true;
    userMoved = true;
    fly = null;
  });
  controls.addEventListener("end", () => {
    dragging = false;
    resumeAt = performance.now() + 3500;
  });

  function applyViewOffset() {
    const area = free || { x: 0, y: 0, w: W, h: H };
    camera.aspect = W / H;
    // Shift the picture so the orbit target sits in the middle of the free area, not of the window.
    // It sits a little below centre, which leaves room for the sky and the name tags above it.
    camera.setViewOffset(W, H, Math.round(W / 2 - (area.x + area.w / 2)), Math.round(H / 2 - (area.y + area.h * drop)), W, H);
  }

  function resize() {
    W = canvas.clientWidth || window.innerWidth;
    H = canvas.clientHeight || window.innerHeight;
    rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
    renderer.setPixelRatio(pixelRatio);
    renderer.setSize(W, H, false);
    applyViewOffset();
  }

  // ---------- picking ----------

  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  let press = null;
  let hoverEvent = null;
  let hovered = null;

  function shopAt(ev) {
    const rect = canvas.getBoundingClientRect();
    pointer.set(((ev.clientX - rect.left) / rect.width) * 2 - 1, -((ev.clientY - rect.top) / rect.height) * 2 + 1);
    raycaster.setFromCamera(pointer, camera);
    const hits = raycaster.intersectObjects(hitMeshes, false);
    return hits.length ? hits[0].object.userData.shop : null;
  }

  canvas.addEventListener("pointerdown", (ev) => {
    press = { x: ev.clientX, y: ev.clientY, at: performance.now() };
    if (typing()) document.activeElement.blur(); // a click on the town hands the keyboard back to walking
  });
  canvas.addEventListener("pointerup", (ev) => {
    const tap = press && Math.hypot(ev.clientX - press.x, ev.clientY - press.y) < 6 && performance.now() - press.at < 600;
    press = null;
    if (!tap) return;
    const shop = shopAt(ev);
    if (shop && handlers.onSelect) handlers.onSelect(shop.name);
  });
  canvas.addEventListener("pointermove", (ev) => {
    hoverEvent = ev;
  });
  canvas.addEventListener("pointerleave", () => {
    hoverEvent = null;
    setHover(null);
  });
  canvas.addEventListener("dblclick", (ev) => {
    if (!shopAt(ev)) focus([]);
  });

  function setHover(shop) {
    if (shop === hovered) return;
    if (hovered) hovered.tag.classList.remove("is-hover");
    hovered = shop;
    if (hovered) hovered.tag.classList.add("is-hover");
    canvas.style.cursor = hovered ? "pointer" : "grab";
  }

  // ---------- gossip arcs ----------

  let hops = [];
  const scratch = new THREE.Vector3();

  function clearHops() {
    for (const hop of hops) {
      scene.remove(hop.tube, hop.points, hop.head);
      hop.tube.geometry.dispose();
      hop.tube.material.dispose();
      hop.points.geometry.dispose();
      hop.points.material.dispose();
      hop.head.material.dispose();
      hop.label.remove();
    }
    hops = [];
    errands = [];
    for (const shop of shopList) {
      shop.lit = false;
      shop.tag.classList.remove("is-lit");
    }
  }

  function buildHop(spec, index, start) {
    const a = shops.get(key(spec.from));
    const b = shops.get(key(spec.to));
    if (!a || !b) return null;
    const self = a === b;

    let curve;
    if (self) {
      curve = new Swirl(a.anchor, 2.3, 2.8, 1.75);
    } else {
      const mid = a.anchor.clone().lerp(b.anchor, 0.5);
      mid.y += 6 + a.anchor.distanceTo(b.anchor) * 0.25;
      curve = new THREE.QuadraticBezierCurve3(a.anchor.clone(), mid, b.anchor.clone());
    }

    const segments = 56;
    const radial = 6;
    const tube = new THREE.Mesh(
      new THREE.TubeGeometry(curve, segments, self ? 0.04 : 0.085, radial, false),
      // Not additive: the thread has to stay visible against the bright sunset too.
      new THREE.MeshBasicMaterial({ color: "#fff3cf", transparent: true, opacity: 0.8, depthWrite: false, fog: false, toneMapped: false })
    );

    const count = self ? 40 : 72;
    const rand = seeded(hashOf(`${spec.from}>${spec.to}`));
    const lag = new Float32Array(count);
    const spread = new Float32Array(count);
    const freq = new Float32Array(count);
    const phase = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      lag[i] = rand();
      spread[i] = 0.05 + rand() * 0.24;
      freq[i] = 0.6 + rand() * 1.2;
      phase[i] = rand() * TAU;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(count * 3), 3).setUsage(THREE.DynamicDrawUsage));
    const points = new THREE.Points(
      geo,
      new THREE.PointsMaterial({
        map: glow,
        color: "#ffdf9a",
        size: 0.8,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        fog: false,
        toneMapped: false,
      })
    );
    points.frustumCulled = false;
    const head = glowSprite(scene, "#fff2cc", 2, 1, 0, -50, 0);
    scene.add(tube, points);

    const label = h("div", "arc-label");
    if (spec.label) label.append(h("b", null, spec.label));
    label.append(h("span", null, self ? `${a.name} remembers` : `${a.name} → ${b.name}`));
    labelLayer.append(label);

    a.lit = b.lit = true;
    a.tag.classList.add("is-lit");
    b.tag.classList.add("is-lit");

    // The same hop on foot: the one who told walks over to the one who was told.
    if (!self) errands.push({ a, b, label: spec.label, at: start + 600 + index * (CHAT_MS + 4000) });

    const mid = curve.getPoint(0.5, new THREE.Vector3());
    return {
      a,
      b,
      self,
      curve,
      tube,
      points,
      head,
      label,
      labelAt: self ? a.anchor.clone().setY(a.anchor.y - SPRITE_SIZE * 0.52) : mid.setY(mid.y + 0.5),
      below: self, // "remembers" hangs under the badge, clear of the name plate
      segments,
      perSegment: radial * 6,
      count,
      lag,
      spread,
      freq,
      phase,
      start: start + index * 1700,
      ms: self ? 1500 : 2300,
      flow: self ? 0.22 : 0.15,
      begun: false,
      landed: false,
      fontSize: 0,
      tall: 2.7,
    };
  }

  // specs: [{from, to, label}], in the order the story travelled. An empty list clears the arcs.
  function setGossip(specs) {
    clearHops();
    const start = reducedMotion ? -1e7 : performance.now() + 250;
    hops = (specs || []).map((spec, i) => buildHop(spec, i, start)).filter(Boolean);
  }

  function stepHops(now) {
    for (const hop of hops) {
      const elapsed = now - hop.start;
      const on = elapsed >= 0;
      hop.tube.visible = hop.points.visible = on;
      if (!on) {
        hop.head.visible = false;
        continue;
      }
      const travel = Math.min(elapsed / hop.ms, 1);
      const reach = ease(travel);
      if (!hop.begun) {
        hop.begun = true;
        hop.a.pulse = 1;
      }
      if (travel >= 1 && !hop.landed) {
        hop.landed = true;
        hop.b.pulse = 1;
      }

      hop.tube.geometry.setDrawRange(0, Math.floor(reach * hop.segments) * hop.perSegment);
      hop.tube.material.opacity = travel < 1 ? 0.9 : 0.62 + 0.14 * Math.sin(now / 420);

      // Travelling: a comet with a tail. Arrived: a steady stream along the arc.
      const pos = hop.points.geometry.attributes.position;
      const looped = ((elapsed - hop.ms) / 1000) * hop.flow;
      for (let i = 0; i < hop.count; i++) {
        const u = travel < 1 ? Math.max(0, reach - hop.lag[i] * 0.42) : (hop.lag[i] + looped) % 1;
        hop.curve.getPoint(u, scratch);
        const wave = now * 0.002 * hop.freq[i] + hop.phase[i];
        pos.setXYZ(
          i,
          scratch.x + Math.sin(wave) * hop.spread[i],
          scratch.y + Math.cos(wave * 0.83) * hop.spread[i],
          scratch.z + Math.sin(wave * 1.21 + 1.3) * hop.spread[i]
        );
      }
      pos.needsUpdate = true;

      hop.head.visible = travel < 1;
      if (hop.head.visible) {
        hop.curve.getPoint(reach, hop.head.position);
        hop.head.scale.setScalar(2 + 0.5 * Math.sin(now / 90));
      }
      hop.label.classList.toggle("is-on", reach > 0.42);
    }
  }

  // ---------- per-frame ----------

  function stepShops(now, dt) {
    const t = now / 1000;
    for (const shop of shopList) {
      const isThinking = key(shop.name) === thinking;
      const bob = reducedMotion ? 0 : Math.sin(t * 1.4 + shop.phase) * 0.12;
      shop.sprite.position.y = shop.spriteY + bob;
      shop.pulse = Math.max(0, shop.pulse - dt * 1.1);
      const beat = isThinking ? 0.5 + 0.5 * Math.sin(t * 7) : 0;
      shop.sprite.scale.setScalar((shop.spriteSize || SPRITE_SIZE) * (1 + 0.07 * beat + 0.22 * shop.pulse));
      shop.halo.scale.setScalar((shop.stroller ? 0.7 : 1) * (1 + 0.08 * beat + 0.5 * shop.pulse));
      shop.haloMat.opacity = clamp(0.55 + 0.15 * Math.sin(t * 2 + shop.phase) + 0.3 * beat + 0.4 * shop.pulse + (shop.lit ? 0.2 : 0), 0, 1);
      if (shop.stroller) {
        syncStroller(shop);
        continue; // no roof, no lamp
      }
      if (shop.light) {
        const flicker = reducedMotion ? 0 : 0.8 * Math.sin(t * 9 + shop.phase * 3) + 0.5 * Math.sin(t * 23 + shop.phase);
        shop.light.intensity = 12 + flicker + 8 * shop.pulse;
      }
      // Lift the roof off a shop the player walks up to, so its keeper can be seen from above.
      const close = Math.hypot(player.pos.x - shop.group.position.x, player.pos.z - shop.group.position.z) < OPEN_ROOF;
      const roof = shop.roofMat;
      roof.opacity += ((close ? 0.14 : 1) - roof.opacity) * Math.min(1, dt * 6);
      roof.depthWrite = roof.opacity > 0.97;
      shop.chimney.visible = roof.opacity > 0.5;
    }
    const chosen = shops.get(selected);
    selRing.visible = Boolean(chosen);
    if (chosen) {
      chosen.halo.getWorldPosition(selRing.position).setY(0.09);
      selRing.scale.setScalar(1 + 0.04 * Math.sin(t * 3));
    }

    if (fireflies && !reducedMotion) {
      const { base, attr, count } = fireflies;
      for (let i = 0; i < count; i++) {
        attr.setXYZ(
          i,
          base[i * 3] + Math.sin(t * 0.5 + i * 1.7) * 0.9,
          base[i * 3 + 1] + Math.sin(t * 0.8 + i * 2.3) * 0.45,
          base[i * 3 + 2] + Math.cos(t * 0.45 + i * 1.1) * 0.9
        );
      }
      attr.needsUpdate = true;
    }
  }

  // Puts an HTML label over a point in the world. Text stays crisp at any size because the
  // label is resized through font-size rather than scaled.
  function placeLabel(item, el, at) {
    scratch.copy(at).project(camera);
    if (scratch.z > 1 || Math.abs(scratch.x) > 1.3 || Math.abs(scratch.y) > 1.3) {
      el.style.visibility = "hidden";
      return;
    }
    const x = Math.round((scratch.x * 0.5 + 0.5) * W);
    const y = Math.round((-scratch.y * 0.5 + 0.5) * H);
    const far = camera.position.distanceTo(at);
    const size = Math.round(clamp(27 / far, 0.6, 1.3) * 25) / 25;
    // A label that would run up under the top bar and its row of buttons is dropped instead.
    if (free && item.tall && !item.below && y - item.tall * size * rem < free.y) {
      el.style.visibility = "hidden";
      return;
    }
    if (size !== item.fontSize) {
      item.fontSize = size;
      el.style.fontSize = `${size}rem`;
    }
    el.style.visibility = "visible";
    el.style.zIndex = String(Math.max(1, 1000 - Math.round(far * 8)));
    el.style.transform = `translate3d(${x}px, ${y}px, 0) translate(-50%, ${item.below ? "0" : "-100%"})`;
  }

  function placeLabels(now) {
    for (const shop of shopList) {
      placeLabel(shop, shop.tag, shop.labelAt);
      const p = shop.person;
      const saying = now < p.sayUntil;
      p.say.el.classList.toggle("is-on", saying);
      if (now < p.sayUntil + 500) placeLabel(p.say, p.say.el, p.head);
      else p.say.el.style.visibility = "hidden";
      // Away from their own counter, a villager carries their name with them.
      if (p.state !== "home" && !saying) placeLabel(p.who, p.who.el, p.head);
      else p.who.el.style.visibility = "hidden";
    }
    for (const hop of hops) placeLabel(hop, hop.label, hop.labelAt);
    if (shopList.length) {
      you.classList.toggle("is-typing", typing());
      you.classList.toggle("is-quiet", Boolean(near) && now < near.person.sayUntil); // they are mid-sentence
      placeLabel(player.label, you, player.head);
    }
  }

  let last = performance.now();
  let frames = 0;
  let slow = 0;

  // If the laptop cannot hold ~60fps at retina resolution, drop the pixel ratio a notch.
  function govern(ms) {
    if (ms > 100) return; // tab was in the background
    frames += 1;
    if (ms > 21) slow += 1;
    if (frames < 90) return;
    if (slow > 50 && pixelRatio > 1) {
      pixelRatio = Math.max(1, pixelRatio - 0.5);
      resize();
    }
    frames = 0;
    slow = 0;
  }

  function frame(now) {
    requestAnimationFrame(frame);
    const ms = now - last;
    last = now;
    govern(ms);
    const dt = Math.min(ms / 1000, 0.1);

    stepExpulsion(now);
    stepPlayer(now, dt);
    stepVisits(now);
    stepWander(now);
    stepPeople(now, dt);
    stepCamera(now, dt);
    // Idle, and not following the player: sway slowly either side of the front view, and drift back to it after a drag.
    const azimuth = controls.getAzimuthalAngle();
    const pace = Math.abs(azimuth) > SWAY * 2 ? 1.6 : 0.4; // hurry home from far out, then amble
    if (azimuth > SWAY) controls.autoRotateSpeed = pace;
    else if (azimuth < -SWAY) controls.autoRotateSpeed = -pace;
    else controls.autoRotateSpeed = Math.sign(controls.autoRotateSpeed) * 0.4;
    controls.autoRotate = !reducedMotion && !follow && !fly && !dragging && now > resumeAt;
    controls.update(dt);
    stepShops(now, dt);
    stepHops(now);
    if (hoverEvent) {
      setHover(dragging ? null : shopAt(hoverEvent));
      hoverEvent = null;
    }

    renderer.render(scene, camera);
    placeLabels(now);
  }

  buildWorld();
  resize();
  window.addEventListener("resize", resize);
  canvas.style.cursor = "grab";
  requestAnimationFrame(frame);

  return {
    // cast: [{name, role, emoji, mood, townsfolk, priceText, priceTone}] straight from /api/state.
    // Townsfolk get no shop: they wander the square.
    setCast(cast) {
      const list = Array.isArray(cast) ? cast : [];
      const sig = list.map((c) => key(c.name)).join("|");
      const rebuilt = sig !== castSig;
      if (rebuilt) {
        const first = castSig === null || !shopList.length;
        castSig = sig;
        buildTown(list);
        focusNames = focusNames.filter((n) => shops.has(key(n)));
        if (first && list.length) {
          // The player arrives on the road in from the south gate, facing the plaza.
          player.pos.set(0, 0, plaza + 6);
          player.fig.group.visible = true;
          nextVisit = performance.now() + 7000;
          // Establishing shot: start high and wide over the town, then come down behind the player.
          const pose = poseFor([]);
          camera.position.copy(pose.target).add(pose.position.clone().sub(pose.target).multiplyScalar(1.55));
          controls.target.copy(pose.target);
          startFollow(2600);
        } else if (!userMoved && !follow) {
          flyTo(poseFor(focusNames), 0);
        }
      }
      for (const c of list) {
        const shop = shops.get(key(c.name));
        if (shop) applyCharacter(shop, c);
      }
      return rebuilt;
    },

    setSelected(name) {
      selected = key(name);
      for (const shop of shopList) shop.tag.classList.toggle("is-selected", key(shop.name) === selected);
    },

    setThinking(name) {
      const next = key(name);
      if (next && next !== thinking) player.talkUntil = performance.now() + 1600; // the player has just spoken
      thinking = next;
      for (const shop of shopList) {
        const p = shop.person;
        const isThinking = key(shop.name) === thinking;
        shop.tag.classList.toggle("is-thinking", isThinking);
        // Up close the shop's sign is out of view, so the wait also shows over the villager's head.
        if (isThinking && !p.pondering) {
          speak(shop, shop.name, "…", 180000);
          p.talkUntil = 0;
          p.pondering = true;
        } else if (!isThinking && p.pondering) {
          p.pondering = false;
          p.sayUntil = 0;
        }
      }
    },

    // list: [{a, b, label}], every pair of townsfolk the graph joins with an edge. Only these call on each other.
    setTies(list) {
      ties = Array.isArray(list) ? list : [];
    },

    // Shows `text` (a line the API returned) over `name`. No text clears it; no name clears everyone's.
    say(name, text) {
      for (const shop of shopList) {
        if (name && key(shop.name) !== key(name)) continue;
        if (name && text) speak(shop, shop.name, text, SAY_MS);
        else if (!shop.person.pondering) shop.person.sayUntil = 0; // the "…" of a villager still thinking stays
      }
    },

    // `name` walks up to the player and says `line`, the one their own decision returned. With
    // sendBack (their decision refused the player) the player is then sent back to the south gate.
    confront(name, line, sendBack) {
      const shop = shops.get(key(name));
      if (!shop || !line || reducedMotion) return false;
      const p = shop.person;
      if (p.state === "confronting" || p.state === "arresting") {
        // A newer decision while they are already on it: it is what they say, and what happens next.
        p.confront = { line, sendBack: !!sendBack };
        if (p.state === "arresting") {
          p.until = performance.now() + CONFRONT_MS;
          speak(shop, shop.name, line, CONFRONT_MS);
        }
        return true;
      }
      if (p.visit && p.visit.host.person.guest === shop) p.visit.host.person.guest = null;
      p.visit = null;
      p.state = "confronting";
      p.confront = { line, sendBack: !!sendBack };
      p.path = [shop.door.clone(), player.pos.clone()];
      if (shop.inside && p.pos.distanceTo(shop.inside) < 0.5) p.path.unshift(shop.inside.clone());
      return true;
    },

    // mob: [{name, line}], everyone who holds a grudge against the player, each with the line
    // their own latest decision returned. They leave whatever they are doing, close in round
    // the player, have their say, and walk the player out through the south gate.
    expel(mob) {
      if (expulsion) return true;
      const list = (Array.isArray(mob) ? mob : [])
        .map((m) => ({ shop: shops.get(key(m && m.name)), line: m && m.line }))
        .filter((m) => m.shop && m.line);
      if (!list.length) return false;
      if (reducedMotion) {
        for (const m of list) speak(m.shop, m.shop.name, m.line, SAY_MS);
        runOutOfTown();
        player.pos.set(0, 0, bound + 5);
        return true;
      }
      release(false);
      player.auto = null;
      chosen = null;
      list.forEach((m, index) => {
        const p = m.shop.person;
        if (p.visit && p.visit.host.person.guest === m.shop) p.visit.host.person.guest = null;
        p.visit = null;
        p.confront = null; // a guard already on her way comes as one of the crowd
        p.state = "mobbing";
        p.mob = { line: String(m.line), index, count: list.length, tellAt: 0 };
        p.path = [m.shop.door.clone(), new THREE.Vector3()];
        if (m.shop.inside && p.pos.distanceTo(m.shop.inside) < 0.5) p.path.unshift(m.shop.inside.clone());
      });
      expulsion = { mob: list.map((m) => m.shop), phase: "gathering", until: performance.now() + GATHER_MS, route: [], slip: 0 };
      startFollow(900);
      return true;
    },

    // True while the town is throwing the player out.
    expelling() {
      return expulsion !== null;
    },

    // True while the player is steering with the keys.
    steering() {
      return held.up || held.down || held.left || held.right;
    },

    // The player walks over to `name` by themselves, and the camera goes with them.
    walkTo(name) {
      const shop = shops.get(key(name));
      if (!shop) return;
      if (!follow) startFollow(800);
      chosen = shop;
      // Already standing with them: stay, and drop any walk still under way to someone else.
      player.auto = shop === near ? null : { shop, until: performance.now() + 12000, slip: 0 };
    },

    setGossip,
    focus,

    // rect: {x, y, w, h} in CSS px, the part of the window the panels leave uncovered.
    setFreeRect(rect) {
      if (!rect || rect.w < 80 || rect.h < 80) return;
      const same = free && Math.abs(free.x - rect.x) + Math.abs(free.y - rect.y) + Math.abs(free.w - rect.w) + Math.abs(free.h - rect.h) < 2;
      if (same) return;
      free = rect;
      applyViewOffset();
      if (!shopList.length || userMoved || follow) return;
      const pose = poseFor(focusNames);
      if (fly) {
        fly.toPos = pose.position; // already on the way: just correct where it lands
        fly.toTarget = pose.target;
      } else {
        flyTo(pose, 700);
      }
    },
  };
}
