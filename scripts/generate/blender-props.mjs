// Builds the props authored in Blender (scripts/blender/props.py) and writes
// them, compressed, into public/models:
//
//   pnpm generate:blender-props              # all of them
//   pnpm generate:blender-props trophy       # one
//
// Needs Blender 5 on the PATH (`brew install --cask blender`), or its binary in
// BLENDER. Each prop bakes in under a minute on an M-series GPU. Lit and clay
// previews land in a new folder, printed at the end. The dumbbell,
// cactus, succulent, small potted plant and desk lamp also draw part of the
// About boot screen, so follow those with `pnpm generate:about-boot`.
import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);
const ALL = [
  ...["trophy", "dumbbell", "circuit-board", "barbell", "basketball"],
  ...["baseball", "kettle", "arduino"],
  ...["potted-plant", "pothos", "monstera", "yucca-plant", "sansevieria"],
  ...["succulent-pot", "cactus", "cup-tea", "microphone"],
  ...["soda-can", "lamp-floor", "open-book", "shaker", "desk-lamp"],
];
const names = [...new Set(process.argv.slice(2))];
const unknown = names.filter((name) => !ALL.includes(name));
if (unknown.length) {
  console.error(`Unknown prop: ${unknown.join(", ")}. Known: ${ALL.join(", ")}`);
  process.exit(1);
}
// Its own folder each run, so two runs never read each other's bakes.
const out = fs.mkdtempSync(path.join(os.tmpdir(), "blender-props-"));

const built = await Promise.all(
  (names.length ? names : ALL).map(async (name) => {
    const raw = path.join(out, `${name}.glb`);
    const build = () =>
      run(
        process.env.BLENDER ?? "blender",
        [
          ...["-b", "--factory-startup", "--python-exit-code", "1"],
          ...["--python", "scripts/blender/props.py", "--"],
          ...["--only", name, "--out", out],
        ],
        { maxBuffer: 64 * 1024 * 1024 },
      );
    // Blender 5.2.1 sometimes traps while Cycles loads its Metal kernels
    // (heap corruption in its own path_source_handle_preprocessor), before our
    // script has done anything. Only a signal is worth a second go.
    const { stdout } = await build().catch((error) => {
      if (!error.signal) throw error;
      console.warn(`${name}: Blender died with ${error.signal}, trying again`);
      return build();
    });
    const target = path.join(out, `${name}.min.glb`);
    await run("npx", [
      ...["--yes", "@gltf-transform/cli@4", "optimize", raw, target],
      ...["--compress", "meshopt", "--texture-compress", "false"],
      ...["--simplify", "false", "--palette", "false", "--join", "false"],
    ]);
    const triangles = /(\d+) triangles/.exec(stdout)?.[1];
    return { name, target, triangles };
  }),
);
// Only once every prop has built, so a failure never ships half a batch.
for (const { name, target, triangles } of built) {
  const shipped = path.join("public", "models", `${name}.glb`);
  fs.copyFileSync(target, shipped);
  const size = (fs.statSync(shipped).size / 1024).toFixed(1);
  console.log(`${shipped} ${size} KB, ${triangles} triangles`);
}
console.log(`Previews: ${out}`);
