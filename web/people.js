// The people of Hollowbrook: low-poly figures built from boxes, and the few poses they need
// (standing, walking, talking). scene.js decides where each one stands and where it goes.
//
// A figure's looks come from the seeded generator it is handed (scene.js seeds it with a hash
// of the character's name), never from who the character is.
import * as THREE from "three";

const SKIN = ["#e8b98f", "#c98f62", "#f0cba4", "#a36b45", "#d9a47a", "#8a5a3a"];
const TUNIC = ["#8a3b2e", "#3f6f78", "#b58a2e", "#5d4f8f", "#4f7a3f", "#a8553f", "#6a6f7a", "#7a4a6a"];
const TROUSERS = ["#3a2f28", "#4a4036", "#2f3a44", "#54463a"];
const HAIR = ["#2a1d14", "#5a3a22", "#8a6a3a", "#b9b2a6", "#6e2f1e", "#1c1a1a"];
const TOPS = ["hair", "hair", "hat", "hood", "bald"];

const box = new THREE.BoxGeometry(1, 1, 1);
// Shadows are baked once for the static town, so a figure carries a soft blob of its own.
const blobGeo = new THREE.CircleGeometry(0.44, 16).rotateX(-Math.PI / 2);
const blobMat = new THREE.MeshBasicMaterial({ color: "#000000", transparent: true, opacity: 0.3, depthWrite: false });
const mats = new Map();
const mat = (color) => {
  if (!mats.has(color)) mats.set(color, new THREE.MeshLambertMaterial({ color }));
  return mats.get(color);
};

function block(parent, color, w, h, d, x, y, z) {
  const mesh = new THREE.Mesh(box, mat(color));
  mesh.scale.set(w, h, d);
  mesh.position.set(x, y, z);
  parent.add(mesh);
  return mesh;
}

// A box hanging from a pivot at (x, y, z), so it swings from the hip or the shoulder.
function limb(parent, color, w, h, d, x, y, z, tip) {
  const pivot = new THREE.Group();
  pivot.position.set(x, y, z);
  block(pivot, color, w, h, d, 0, -h / 2, 0);
  if (tip) block(pivot, tip, w * 0.9, 0.12, d * 0.9, 0, -h - 0.05, 0);
  parent.add(pivot);
  return pivot;
}

// rand: a seeded generator, so the same seed always gives the same person.
// look: {skin, tunic, trousers, hair, top, apron, beard} pins any of the choices (the player uses it).
// Local +Z is the way the figure faces.
export function buildFigure(rand, look = {}) {
  const pick = (list) => list[Math.floor(rand() * list.length)];
  const skin = look.skin || pick(SKIN);
  const tunic = look.tunic || pick(TUNIC);
  const trousers = look.trousers || pick(TROUSERS);
  const hair = look.hair || pick(HAIR);
  const top = look.top || pick(TOPS);
  const apron = look.apron == null ? rand() < 0.5 : look.apron;
  const beard = look.beard == null ? rand() < 0.35 : look.beard;

  const group = new THREE.Group();
  const rig = new THREE.Group(); // bobs with each step
  group.add(rig);

  const legL = limb(rig, trousers, 0.2, 0.74, 0.22, -0.13, 0.74, 0);
  const legR = limb(rig, trousers, 0.2, 0.74, 0.22, 0.13, 0.74, 0);
  block(rig, tunic, 0.56, 0.68, 0.32, 0, 1.07, 0);
  block(rig, "#3a281c", 0.58, 0.07, 0.34, 0, 0.82, 0);
  if (apron) block(rig, "#e6dcc6", 0.4, 0.6, 0.04, 0, 0.98, 0.17);
  const armL = limb(rig, tunic, 0.16, 0.54, 0.18, -0.37, 1.39, 0, skin);
  const armR = limb(rig, tunic, 0.16, 0.54, 0.18, 0.37, 1.39, 0, skin);

  const head = new THREE.Group();
  head.position.set(0, 1.43, 0);
  rig.add(head);
  block(head, skin, 0.38, 0.38, 0.36, 0, 0.21, 0);
  block(head, "#20150e", 0.06, 0.07, 0.02, -0.09, 0.25, 0.185);
  block(head, "#20150e", 0.06, 0.07, 0.02, 0.09, 0.25, 0.185);
  if (beard) block(head, hair, 0.3, 0.14, 0.06, 0, 0.07, 0.17);
  if (top === "hair") {
    block(head, hair, 0.42, 0.13, 0.4, 0, 0.45, -0.01);
    block(head, hair, 0.42, 0.3, 0.1, 0, 0.31, -0.17);
  } else if (top === "hat") {
    block(head, "#5a4130", 0.64, 0.05, 0.62, 0, 0.42, 0);
    block(head, "#5a4130", 0.36, 0.2, 0.34, 0, 0.53, 0);
  } else if (top === "hood") {
    block(head, tunic, 0.46, 0.45, 0.32, 0, 0.24, -0.07);
    block(head, tunic, 0.46, 0.1, 0.42, 0, 0.45, 0);
  }

  const blob = new THREE.Mesh(blobGeo, blobMat);
  blob.position.y = 0.07;
  group.add(blob);

  return { group, rig, legL, legR, armL, armR, head, stride: rand() * 6, swing: 0, talk: 0 };
}

// Moves the limbs for one frame. t in seconds, speed in units per second;
// talking raises a hand and sets the head nodding.
export function poseFigure(fig, t, dt, speed, talking) {
  const k = Math.min(1, dt * 10);
  fig.swing += ((speed > 0.05 ? Math.min(1, speed / 3.5) : 0) - fig.swing) * k;
  fig.talk += ((talking ? 1 : 0) - fig.talk) * k;
  fig.stride += speed * dt * 2.6;
  const step = Math.sin(fig.stride) * 0.75 * fig.swing;
  fig.legL.rotation.x = step;
  fig.legR.rotation.x = -step;
  fig.armL.rotation.x = -step * 0.8;
  fig.armR.rotation.x = step * 0.8 * (1 - fig.talk) + (-1.15 + Math.sin(t * 7) * 0.28) * fig.talk;
  fig.rig.position.y = Math.abs(Math.sin(fig.stride)) * 0.05 * fig.swing;
  fig.head.rotation.x = Math.sin(t * 5.5) * 0.09 * fig.talk;
  fig.head.rotation.y = Math.sin(t * 2.3) * 0.14 * fig.talk;
}
