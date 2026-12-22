import { MeshoptDecoder } from "meshoptimizer";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";

/** For tests: loads a prop's shape and skips its textures, which Node can't
 * decode. */
export const geometryOnlyLoader = () =>
  new GLTFLoader()
    .register(() => ({
      name: "geometry-only",
      loadMaterial: async () => new THREE.MeshBasicMaterial(),
    }))
    .setMeshoptDecoder(MeshoptDecoder);
