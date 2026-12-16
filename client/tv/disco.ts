// The Points Party disco ball (DESIGN.md: its box is thrown up, opens, and the ball hangs from an invisible ceiling;
// several hang side by side in a row centred over the stage). Mirror tiles are faked with a shade per facet, since the
// scene has no environment to reflect; a few tiles catch the light in colour.
import * as THREE from 'three';

export const DISCO_RADIUS = 0.38;
const R = DISCO_RADIUS;
const HANG = 40; // the wire, up out of the picture whatever the shot

function ballGeometry() {
  const geo = new THREE.IcosahedronGeometry(R, 3).toNonIndexed();
  const n = geo.attributes.position.count;
  const colors = new Float32Array(n * 3);
  const glints = [new THREE.Color('#ff5fd2'), new THREE.Color('#5fd8ff'), new THREE.Color('#ffe45f')];
  const c = new THREE.Color();
  for (let f = 0; f < n / 3; f++) {
    const r = Math.random();
    if (r < 0.08) c.copy(glints[f % glints.length]);
    else c.setScalar(0.55 + Math.random() * 0.45);
    for (let v = 0; v < 3; v++) c.toArray(colors, (f * 3 + v) * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geo;
}

const mat = new THREE.MeshStandardMaterial({
  vertexColors: true, flatShading: true, metalness: 0.35, roughness: 0.2, emissive: 0x222222,
});
const stringMat = new THREE.MeshBasicMaterial({ color: 0x333333 });
const SPOT_COLORS = ['#ff4fd8', '#4fd8ff', '#ffe14f', '#7dff6a', '#ff7b3a'].map(c => new THREE.Color(c));

export class DiscoBall {
  readonly root = new THREE.Group();
  private ball: THREE.Mesh;

  constructor() {
    this.ball = new THREE.Mesh(ballGeometry(), mat);
    this.ball.castShadow = true;
    const string = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, HANG), stringMat);
    string.position.y = R + HANG / 2;
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 0.08, 12), stringMat);
    cap.position.y = R + 0.02;
    this.root.add(this.ball, string, cap);
  }

  /** Spins slowly; `pop` (seconds since it appeared) swells in with a wobble, to `size`. */
  update(dt: number, pop: number, size = 1) {
    this.ball.rotation.y += dt * (this.spots.length ? 2.2 : 0.9);
    const s = pop < 0.15 ? pop / 0.15 : 1 + 0.2 * Math.exp(-(pop - 0.15) * 6) * Math.sin((pop - 0.15) * 18);
    this.root.scale.setScalar(Math.max(0.001, s * size));
  }

  /**
   * The party lights (the tally): coloured spots from the ball sweeping the floor and strobing; the ball glints with
   * them. `t`: seconds since they came on; off with undefined.
   */
  private spots: { light: THREE.SpotLight; phase: number }[] = [];
  lights(t: number | undefined, scene: THREE.Object3D, aim?: THREE.Vector3) {
    if (t === undefined) {
      for (const s of this.spots.splice(0)) { s.light.target.removeFromParent(); s.light.removeFromParent(); s.light.dispose(); }
      mat.emissive.setHex(0x222222);
      return;
    }
    if (!this.spots.length) {
      for (let i = 0; i < 3; i++) {
        const light = new THREE.SpotLight(SPOT_COLORS[i], 0, 0, 0.16, 0.5, 1);
        this.root.add(light);
        scene.add(light.target);
        this.spots.push({ light, phase: (i / 3) * Math.PI * 2 + Math.random() });
      }
    }
    // They sweep round `aim` (what the camera looks at), or under the ball.
    const world = aim ?? this.root.getWorldPosition(new THREE.Vector3());
    for (const [i, s] of this.spots.entries()) {
      const a = t * 1.6 + s.phase, r = 2.5 + Math.sin(t * 0.9 + i) * 2;
      s.light.target.position.set(world.x + Math.cos(a) * r, 0, world.z + Math.sin(a) * r);
      // Strobing: each spot flashes on its own beat.
      const beat = (t * 4 + i * 0.37) % 1;
      s.light.intensity = Math.min(1, t * 2) * (beat < 0.5 ? 220 : 20);
      s.light.color.copy(SPOT_COLORS[(Math.floor(t * 2) + i) % SPOT_COLORS.length]);
    }
    mat.emissive.setScalar(0.15 + 0.35 * ((t * 4) % 1 < 0.5 ? 1 : 0));
  }

  dispose() {
    this.lights(undefined, this.root);
    this.root.removeFromParent();
    this.ball.geometry.dispose();
  }
}
