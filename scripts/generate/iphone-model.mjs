// Builds public/models/iphone-18-pro.glb, the Projects phone, from the
// Sketchfab download of "Apple iPhone 18 Pro Glacier 2026" by UnknownOrigin
// (Free Standard licence; listed in public/models/LICENSES.json):
// https://sketchfab.com/3d-models/apple-iphone-18-pro-glacier-2026-45c182d5b0ae4e80a67038d04de0b573
//
// Sketchfab only hands the file to a signed-in account, so download the GLB
// (1024 px textures) by hand and pass its path:
//
//   node scripts/generate/iphone-model.mjs ~/Downloads/apple_iphone_18_pro_glacier_2026.glb
//
// The download is 4.1 MB and 71k triangles, nearly all of it raw float
// geometry. This drops the tangents, second UV set and vertex colours the
// room never reads, shrinks the lens textures to 256 px, simplifies lightly
// and meshopt-compresses: about 350 KB and 18k triangles. Materials stay
// separate (no palette merge), since IPhone.tsx adjusts them by kind.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const source = process.argv[2];
if (!source || !fs.existsSync(source)) {
  console.error("usage: node scripts/generate/iphone-model.mjs <download.glb>");
  process.exit(1);
}
const out = path.join(process.cwd(), "public", "models", "iphone-18-pro.glb");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "iphone-model-"));

const buf = fs.readFileSync(source);
const jsonLength = buf.readUInt32LE(12);
const json = JSON.parse(buf.subarray(20, 20 + jsonLength).toString("utf8"));
const bin = buf.subarray(
  20 + jsonLength + 8,
  20 + jsonLength + 8 + buf.readUInt32LE(20 + jsonLength),
);
for (const mesh of json.meshes)
  for (const primitive of mesh.primitives)
    for (const attribute of ["TANGENT", "TEXCOORD_1", "COLOR_0"])
      delete primitive.attributes[attribute];
let jsonChunk = Buffer.from(JSON.stringify(json), "utf8");
jsonChunk = Buffer.concat([
  jsonChunk,
  Buffer.alloc((4 - (jsonChunk.length % 4)) % 4, 0x20),
]);
const binChunk = Buffer.concat([bin, Buffer.alloc((4 - (bin.length % 4)) % 4)]);
const glb = Buffer.alloc(12 + 8 + jsonChunk.length + 8 + binChunk.length);
glb.write("glTF", 0);
glb.writeUInt32LE(2, 4);
glb.writeUInt32LE(glb.length, 8);
glb.writeUInt32LE(jsonChunk.length, 12);
glb.write("JSON", 16);
jsonChunk.copy(glb, 20);
glb.writeUInt32LE(binChunk.length, 20 + jsonChunk.length);
glb.write("BIN\0", 24 + jsonChunk.length);
binChunk.copy(glb, 28 + jsonChunk.length);
const stripped = path.join(tmp, "stripped.glb");
fs.writeFileSync(stripped, glb);

const resized = path.join(tmp, "resized.glb");
const cli = (...args) =>
  execFileSync("npx", ["--yes", "@gltf-transform/cli@4", ...args], {
    stdio: "pipe",
  });
cli("resize", stripped, resized, "--width", "256", "--height", "256");
cli(
  "optimize",
  resized,
  out,
  "--compress",
  "meshopt",
  "--texture-compress",
  "false",
  "--simplify-error",
  "0.001",
  "--palette",
  "false",
);
console.log(`${out} ${(fs.statSync(out).size / 1024).toFixed(1)} KB`);
