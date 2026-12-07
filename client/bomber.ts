// Bomble's dog bomber, on the TV and on the phone: "Dog in plane" by Nikki Morin (Poly Pizza, CC BY 3.0) with our
// own stubby cartoon nuke strapped flat under its belly.
import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';

/**
 * The yellow band round Bomble's nuke: four radiation trefoils on hazard yellow. The canvas has the band's own
 * proportions (round the body ÷ band height ≈ 16), so the signs stay round.
 */
function hazardBand() {
  const c = document.createElement('canvas');
  c.width = 1024; c.height = 64;
  const g = c.getContext('2d')!;
  g.fillStyle = '#f2c21b'; g.fillRect(0, 0, 1024, 64);
  g.fillStyle = '#1d1d1b';
  for (let k = 0; k < 4; k++) {
    const x = 128 + k * 256, y = 32;
    g.beginPath(); g.arc(x, y, 5, 0, Math.PI * 2); g.fill();
    for (let b = 0; b < 3; b++) {
      const a = -Math.PI / 2 + (b * Math.PI * 2) / 3;
      g.beginPath();
      g.arc(x, y, 26, a - 0.5, a + 0.5);
      g.arc(x, y, 9, a + 0.5, a - 0.5, true);
      g.closePath(); g.fill();
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Bomble's tiny stubby nuke, our own model: a fat, almost round body with a red nose, a hazard band, and four fins
 * held in a square box stabilizer. Built nose-down along +y, so the string ties onto the top of the box tail.
 * `size` is the body's widest diameter. Returns the group, its full height, and `hull`: the body alone (nose to tail,
 * no fins), which is what any hitbox should use later. The fins are for looks.
 */
export function nuke(size: number) {
  const k = size / 1.04; // the profile below is 1.04 wide at its fattest
  const L = 1.12; // stretches the profile lengthwise: a touch longer than round
  const flat = (color: number, extra: THREE.MeshStandardMaterialParameters = {}) =>
    new THREE.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0.15, flatShading: true, ...extra });
  const steel = flat(0x5d6b3c), dark = flat(0x3a3f3a, { side: THREE.DoubleSide });
  const lathe = (pts: [number, number][], mat: THREE.Material) =>
    new THREE.Mesh(new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r * k, y * L * k)), 14), mat);

  const g = new THREE.Group();
  g.add(lathe([[0, 0], [0.22, 0.03], [0.38, 0.1], [0.47, 0.2]], flat(0xd9412b))); // red nose
  const hull = lathe([[0.47, 0.2], [0.5, 0.26], [0.52, 0.38], [0.52, 0.5], [0.48, 0.62], [0.4, 0.73], [0.28, 0.82],
    [0.17, 0.88], [0.15, 0.9]], steel); // the fat body, tapering to the tail
  g.add(hull);
  const band = new THREE.Mesh(new THREE.CylinderGeometry(0.53 * k, 0.53 * k, 0.21 * k, 14, 1, true),
    flat(0xffffff, { map: hazardBand(), flatShading: false }));
  band.position.y = 0.44 * L * k;
  g.add(band);
  const tail = new THREE.Mesh(new THREE.CylinderGeometry(0.11 * k, 0.15 * k, 0.24 * k, 10), dark);
  tail.position.y = (0.9 * L + 0.1) * k;
  g.add(tail);
  // Four fins from the tail out to a square box: Fat Man's tail, cartoon-sized (a little oversized on purpose).
  const box = 0.74 * k, boxH = 0.32 * k, boxY = (0.9 * L + 0.14) * k;
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    // Fins run out through the box's corners and poke past them, so they read in silhouette from any side.
    const d = a + Math.PI / 4, reach = box * 0.72 + 0.12 * k;
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.035 * k, boxH * 0.95, reach), dark);
    fin.position.set(Math.sin(d) * reach / 2, boxY, Math.cos(d) * reach / 2);
    fin.rotation.y = d;
    const plate = new THREE.Mesh(new THREE.BoxGeometry(box, boxH, 0.03 * k), dark);
    plate.position.set(Math.sin(a) * box / 2, boxY, Math.cos(a) * box / 2);
    plate.rotation.y = a;
    g.add(fin, plate);
  }
  g.traverse(o => { (o as THREE.Mesh).castShadow = true; });
  return { group: g, height: boxY + boxH / 2, hull };
}

/**
 * Bomble's delivery plane: "Dog in plane" by Nikki Morin (Poly Pizza, CC BY 3.0), used as is. Loaded once and
 * shared; each avatar gets a clone, scaled so its length is `size`, nose along +x, centred on its belly.
 */
let dogPlaneGltf: Promise<GLTF> | undefined;
// The model sits turned in its file: its nose points along this axis (measured from the propeller's disc), and the
// propeller (the grey material) spins round it, through this point.
export const DOG_NOSE = new THREE.Vector3(0.835, -0.056, -0.547).normalize();
const DOG_PROP_AT = new THREE.Vector3(0.235, -0.339, 0.059);
// The first dog plane on a player keeps the model's own pink; the next ones get their own colours.
export const PLANE_COLORS = [undefined, 0x3d8be8, 0xf2c12e, 0x47b04b, 0xa45de0];
export function dogPlane(size: number, color?: number) {
  const g = new THREE.Group();
  const made: { group: THREE.Group; prop?: THREE.Mesh } = { group: g };
  (dogPlaneGltf ??= new GLTFLoader().loadAsync('/models/DogPlane.glb')).then(gltf => {
    const m = gltf.scene.clone(true);
    m.quaternion.setFromUnitVectors(DOG_NOSE, new THREE.Vector3(1, 0, 0)); // nose along +x
    m.traverse(o => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.castShadow = true;
      const mat = (mesh.material = (mesh.material as THREE.MeshStandardMaterial).clone()); // its own, for its colour
      if (mat.name === 'mat7' && color !== undefined) mat.color.setHex(color); // the pink body
      if (mat.name === 'mat15') { // the propeller: its own pivot, so it can spin
        mesh.geometry = mesh.geometry.clone().translate(-DOG_PROP_AT.x, -DOG_PROP_AT.y, -DOG_PROP_AT.z);
        mesh.position.add(DOG_PROP_AT);
        made.prop = mesh;
      }
    });
    const fit = new THREE.Group();
    fit.add(m);
    fit.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(fit), dims = box.getSize(new THREE.Vector3());
    const s = size / dims.x;
    fit.scale.setScalar(s);
    const c = box.getCenter(new THREE.Vector3());
    fit.position.set(-c.x * s, -box.min.y * s, -c.z * s); // lowest point (the propeller tip) at y=0
    g.add(fit);
  });
  return made;
}

export type DogPlane = ReturnType<typeof dogPlane>;

/**
 * A whole dog bomber: the i-th dog plane on a player (its colour) with a fresh nuke strapped under it. `length` is the
 * plane's length; the nuke is sized to match. Nose along +x, belly at y=0.
 */
export function buildBomber(length: number, i: number) {
  const k = (length * 0.17 / 0.33) / 1.04, made = nuke(length * 0.17 / 0.33);
  const nukeObj = made.group;
  const strap = new THREE.MeshStandardMaterial({ color: 0x2a2622, roughness: 0.8 });
  for (const [y, r] of [[0.3, 0.51], [0.68, 0.45]]) { // two straps round the body, each with a peg up to the belly
    const ring = new THREE.Mesh(new THREE.TorusGeometry(r * k, 0.025 * k, 6, 16), strap);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = y * 1.12 * k;
    const peg = new THREE.Mesh(new THREE.BoxGeometry(0.16 * k, 0.05 * k, 0.08 * k), strap);
    peg.position.set((r + 0.07) * k, y * 1.12 * k, 0);
    nukeObj.add(ring, peg);
  }
  nukeObj.rotation.z = Math.PI / 2; // nose-down along y → nose forward along +x, the plane's way
  nukeObj.position.x = made.height / 2;
  const bomb = new THREE.Group();
  bomb.add(nukeObj);
  bomb.position.set(-0.1 * k, -0.3 * k, 0); // tucked up against the belly (the propeller hangs lower than it)
  const plane = dogPlane(length, PLANE_COLORS[i % PLANE_COLORS.length]); // tiny: about the nuke's size
  plane.group.add(bomb);
  return { plane, bomb };
}
