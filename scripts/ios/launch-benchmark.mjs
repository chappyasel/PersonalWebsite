// Times how long the iOS app takes to show Home's room, on a real iPhone,
// cold and warm. Each run kills the app and launches it over devicectl with
// `-ChappyLaunchBenchmark <run id>`; a cold run adds `-ChappyColdStart YES`,
// which clears the web cache, local storage and saved room covers first, as on
// the first launch after install (cookies stay). The app writes one JSON line
// per run to Documents/launch-benchmark.jsonl (ios/Chappy/LaunchBenchmark.swift),
// and this script copies it back and prints a table.
//
//   pnpm ios:launch-benchmark [--runs 5] [--device <udid or name>] [--out file.json]
//
// Runs alternate cold, warm, cold, warm..., so each warm run is the second
// launch after a fresh one. The phone has to be unlocked, and its app built
// from a main that has LaunchBenchmark.swift (`pnpm ios:phone`). It loads the
// production site, so measure over the network you care about.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const BUNDLE = "com.chappyasel.site";
const args = process.argv.slice(2);
const option = (name, fallback) => {
  const index = args.indexOf(`--${name}`);
  return index === -1 ? fallback : args[index + 1];
};
const runs = Number(option("runs", 5));
const settleMs = Number(option("settle-ms", 5000));
const timeoutMs = Number(option("timeout-ms", 90000));
const scratch = mkdtempSync(join(tmpdir(), "chappy-launch-"));
const out = option("out", join(scratch, "results.json"));

const devicectl = (...rest) =>
  execFileSync("xcrun", ["devicectl", ...rest], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });

function findDevice() {
  const wanted = option("device", null);
  const file = join(scratch, "devices.json");
  devicectl("list", "devices", "--json-output", file);
  const devices = JSON.parse(readFileSync(file, "utf8")).result.devices;
  const phones = devices.filter(
    (d) =>
      d.hardwareProperties?.deviceType === "iPhone" &&
      d.connectionProperties?.pairingState === "paired" &&
      d.connectionProperties?.tunnelState !== "unavailable",
  );
  const match = wanted
    ? phones.find(
        (d) =>
          d.hardwareProperties.udid === wanted ||
          d.deviceProperties.name === wanted,
      )
    : phones[0];
  if (!match) {
    console.error(
      wanted
        ? `No reachable iPhone matches ${wanted}.`
        : "No paired iPhone is reachable over USB or Wi-Fi.",
    );
    process.exit(1);
  }
  return match.hardwareProperties.udid;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function readResults(device) {
  const file = join(scratch, "launch-benchmark.jsonl");
  try {
    devicectl(
      "device",
      "copy",
      "from",
      "--device",
      device,
      "--domain-type",
      "appDataContainer",
      "--domain-identifier",
      BUNDLE,
      "--source",
      "Documents/launch-benchmark.jsonl",
      "--destination",
      file,
    );
    return readFileSync(file, "utf8")
      .split("\n")
      .filter(Boolean)
      .map((line) => JSON.parse(line));
  } catch {
    return [];
  }
}

async function runOnce(device, cold, index) {
  const id = `${Date.now()}-${cold ? "cold" : "warm"}-${index}`;
  const launchArgs = ["-ChappyLaunchBenchmark", id];
  if (cold) launchArgs.push("-ChappyColdStart", "YES");
  try {
    devicectl(
      "device",
      "process",
      "launch",
      "--device",
      device,
      "--terminate-existing",
      BUNDLE,
      ...launchArgs,
    );
  } catch (error) {
    const text = String(error.stderr || error.message);
    console.error(
      /lock/i.test(text)
        ? "The phone is locked: unlock it and run again."
        : text.trim(),
    );
    process.exit(1);
  }
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    await sleep(3000);
    const line = readResults(device).find((r) => r.run === id);
    if (line) return line;
  }
  return { run: id, cold, boot: "timeout", marks: {} };
}

// Times in ms after the process started. The page's own times are after its
// timeOrigin, which the line also carries.
function row(r) {
  const page = r.page ?? {};
  const offset = page.timeOrigin ? page.timeOrigin - r.processStart : null;
  const at = (t) => (offset != null && t ? Math.round(offset + t) : null);
  const kinds = page.resources ?? {};
  const total = (key) =>
    Object.values(kinds).reduce((sum, k) => sum + (k[key] ?? 0), 0);
  return {
    mode: r.cold ? "cold" : "warm",
    boot: r.boot,
    load: r.marks?.load ?? null,
    firstByte: at(page.ttfb),
    html: at(page.html),
    domReady: at(page.domContentLoaded),
    networkQuiet: at(page.networkQuiet),
    live: r.marks?.live ?? r.marks?.fallback ?? null,
    coverTimeout: r.marks?.coverTimeout ?? null,
    requests: total("count"),
    cached: total("cached"),
    kb: total("kb"),
  };
}

const s = (ms) => (ms == null ? "-" : (ms / 1000).toFixed(2));
const median = (values) => {
  const v = values.filter((x) => x != null).sort((a, b) => a - b);
  if (!v.length) return null;
  const mid = Math.floor(v.length / 2);
  return v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2;
};

const device = findDevice();
console.log(`iPhone ${device}: ${runs} cold and ${runs} warm launches`);
const results = [];
for (let i = 0; i < runs; i++) {
  for (const cold of [true, false]) {
    const r = await runOnce(device, cold, i);
    results.push(r);
    const x = row(r);
    console.log(
      `${x.mode} ${i + 1}: ${x.boot} at ${s(x.live)} s, network quiet ${s(x.networkQuiet)} s, ${x.kb} KB`,
    );
    // Let the HTTP cache finish writing before the next launch kills the app.
    await sleep(settleMs);
  }
}
writeFileSync(out, `${JSON.stringify(results, null, 2)}\n`);

const rows = results.map(row);
const columns = [
  "load",
  "firstByte",
  "html",
  "domReady",
  "networkQuiet",
  "live",
];
console.log(`\nSeconds after the app process started (median of ${runs}):`);
console.log(["mode", ...columns, "requests", "cached", "KB"].join("\t"));
for (const mode of ["cold", "warm"]) {
  const group = rows.filter((x) => x.mode === mode);
  console.log(
    [
      mode,
      ...columns.map((c) => s(median(group.map((x) => x[c])))),
      median(group.map((x) => x.requests)),
      median(group.map((x) => x.cached)),
      median(group.map((x) => x.kb)),
    ].join("\t"),
  );
}
const late = rows.filter((x) => x.coverTimeout != null).length;
if (late)
  console.log(
    `${late} run(s) passed the 10 s cover limit, so the page showed before the room.`,
  );
console.log(`\nEvery line: ${out}`);
