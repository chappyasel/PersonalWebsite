// What the room's metal reflects.
//
// `scene.environment` is three soft lights on black, which keeps painted props
// matte but leaves metal with nothing to mirror, so it lands as flat grey. A
// prop that opts in gets this instead: the sky, the grass and the warm lights
// to either side, measured from the live room at every shelf on 2026-12-22.
// All fourteen shelf positions saw nearly the same light, so one picture per
// theme serves the room, and drawing it costs one sphere, once.
import { useThree } from "@react-three/fiber";
import * as THREE from "three";

type Sight = Readonly<{
  zenith: readonly [number, number, number];
  horizon: readonly [number, number, number];
  farGrass: readonly [number, number, number];
  nearGrass: readonly [number, number, number];
  lamps: readonly [number, number, number];
  /** Night metal needs lifting to read at all; day metal turns blue at full
   * strength. Folded in here so materials keep `envMapIntensity` 1 at rest. */
  strength: number;
}>;

// Linear radiance.
const SIGHTS: Record<"light" | "dark", Sight> = {
  light: {
    zenith: [0.01, 0.16, 0.46],
    horizon: [0.13, 0.3, 0.51],
    farGrass: [0.13, 0.23, 0.1],
    nearGrass: [0.08, 0.15, 0.06],
    lamps: [0.36, 0.2, 0.08],
    strength: 0.6,
  },
  dark: {
    zenith: [0.015, 0.02, 0.06],
    horizon: [0.035, 0.045, 0.08],
    farGrass: [0.04, 0.07, 0.045],
    nearGrass: [0.025, 0.045, 0.03],
    lamps: [0.42, 0.28, 0.14],
    strength: 1.6,
  },
};

const VERTEX = `
  varying vec3 vDirection;
  void main() {
    vDirection = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const FRAGMENT = `
  uniform vec3 zenith;
  uniform vec3 horizon;
  uniform vec3 farGrass;
  uniform vec3 nearGrass;
  uniform vec3 lamps;
  uniform float strength;
  varying vec3 vDirection;
  void main() {
    vec3 d = normalize(vDirection);
    vec3 sky = mix(horizon, zenith, smoothstep(0.02, 0.3, d.y));
    vec3 grass = mix(farGrass, nearGrass, smoothstep(0.05, 0.5, -d.y));
    vec3 seen = mix(grass, sky, smoothstep(-0.03, 0.03, d.y));
    float side = smoothstep(0.45, 0.95, abs(d.x));
    float height = d.y / 0.09;
    seen += lamps * side * exp(-height * height);
    gl_FragColor = vec4(seen * strength, 1.0);
  }
`;

// The size drei's <Environment resolution={256}> produces. Matching it keeps
// an opted-in material on the shader program its neighbours already compiled.
const SIZE = 256;

const cache = new WeakMap<
  THREE.WebGLRenderer,
  Partial<Record<"light" | "dark", THREE.Texture>>
>();

export function roomReflection(
  gl: THREE.WebGLRenderer,
  dark: boolean,
): THREE.Texture {
  const theme = dark ? "dark" : "light";
  const drawn = cache.get(gl) ?? {};
  const hit = drawn[theme];
  if (hit) return hit;
  const { strength, ...colors } = SIGHTS[theme];
  const scene = new THREE.Scene();
  const geometry = new THREE.SphereGeometry(10, 32, 16);
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    uniforms: {
      strength: { value: strength },
      ...Object.fromEntries(
        Object.entries(colors).map(([name, rgb]) => [
          name,
          { value: new THREE.Vector3(...rgb) },
        ]),
      ),
    },
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
  });
  scene.add(new THREE.Mesh(geometry, material));
  const generator = new THREE.PMREMGenerator(gl);
  const { texture } = generator.fromScene(scene, 0, 0.1, 100, { size: SIZE });
  generator.dispose();
  geometry.dispose();
  material.dispose();
  drawn[theme] = texture;
  cache.set(gl, drawn);
  return texture;
}

const off =
  typeof window !== "undefined" &&
  new URLSearchParams(window.location.search).get("room-reflections") === "off";

/** The baked maps stop at 0.4 metal, the most that still read against
 * `scene.environment`. With something to mirror they can go further. */
export const REFLECTIVE_METALNESS = 1.6;

/** The picture for a metal prop's `envMap`. Null when the prop doesn't ask
 * for one, and under `?room-reflections=off`, which shows the room without. */
export function useRoomReflection(
  dark: boolean,
  wanted = true,
): THREE.Texture | null {
  const gl = useThree((state) => state.gl);
  return wanted && !off ? roomReflection(gl, dark) : null;
}
