// Times how long the iOS app takes to show Home's room, on a real iPhone,
// cold and warm. Each run kills the app and launches it over devicectl with
// `-ChappyLaunchBenchmark <run id>` and `-ChappyBenchmarkStore <uuid>`, which
// gives Home a WebKit data store of its own, so the app's real cache and
// storage stay as they were. A cold run (`-ChappyColdStart YES`) gets a new,
// empty store, as on the first launch after install; the warm run after it
// reuses that store. The app writes one JSON line per run to
// Documents/launch-benchmark.jsonl (ios/Chappy/LaunchBenchmark.swift), and
// this script copies it back and prints a table.
//
//   pnpm ios:launch-benchmark [--runs 5] [--device <udid or name>] [--out file.json]
//
// Runs alternate cold, warm, cold, warm..., so each warm run is the second
// launch after a fresh one. The phone has to be unlocked, and its app built
// from a main that has LaunchBenchmark.swift (`pnpm ios:phone`). It loads the
// production site, so measure over the network you care about.
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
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
const settleMs = Number(option("settle-ms", 2000));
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
    // One line at a time, so a line cut short by a killed app hides nothing.
    return readFileSync(file, "utf8")
      .split("\n")
      .flatMap((line) => {
        try {
          return line ? [JSON.parse(line)] : [];
        } catch {
          return [];
        }
      });
  } catch {
    return [];
  }
}

async function runOnce(device, cold, index, store) {
  let id;
  // devicectl sometimes loses the new process's id (CoreDeviceError 10004)
  // though the app launched; launching again starts the run over, under a new
  // id, so a line the first process wrote can't pass for the retry's.
  for (let attempt = 1; ; attempt++) {
    id = `${Date.now()}-${cold ? "cold" : "warm"}-${index}-${attempt}`;
    const launchArgs = [
      "-ChappyLaunchBenchmark",
      id,
      "-ChappyBenchmarkStore",
      store,
    ];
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
        // Without the separator devicectl reads `-ChappyBenchmarkStore` as
        // its own clustered short flags.
        "--",
        ...launchArgs,
      );
      break;
    } catch (error) {
      const text = String(error.stderr || error.message);
      if (/lock/i.test(text)) {
        console.error("The phone is locked: unlock it and run again.");
        process.exit(1);
      }
      if (attempt >= 3) {
        console.error(text.trim());
        process.exit(1);
      }
      await sleep(3000);
    }
  }
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    await sleep(3000);
    const line = readResults(device).find((r) => r.run === id);
    if (line) return line;
  }
  return { run: id, cold, boot: "timeout", marks: {} };
}

let anyLine = false;

// Times in ms after the process started. The page's own times are after its
// timeOrigin, which the line also carries. Requests come from the read 5 s
// after the room settled (`later`), so ones that finished after `live` count;
// "last response" is the last of them to finish within that window, and a
// request still loading then isn't counted. A late read from another document
// (a reload) is ignored. A run that didn't go live keeps its numbers missing
// rather than zero.
function row(r) {
  const page = r.page ?? {};
  const later =
    r.later && r.later.timeOrigin === page.timeOrigin ? r.later : page;
  const offset = page.timeOrigin ? page.timeOrigin - r.processStart : null;
  const at = (t) => (offset != null && t ? Math.round(offset + t) : null);
  const kinds = later.resources;
  const total = (key) =>
    kinds
      ? Object.values(kinds).reduce((sum, k) => sum + (k[key] ?? 0), 0)
      : null;
  return {
    mode: r.cold ? "cold" : "warm",
    // A boot that failed and went live on the app's reload: its time spans
    // both attempts, its requests only the second.
    boot:
      r.boot === "live" && r.marks?.failedReload != null ? "recovered" : r.boot,
    load: r.marks?.load ?? null,
    firstByte: at(later.ttfb),
    html: at(later.html),
    domReady: at(later.domContentLoaded),
    lastResponse: at(later.lastResponseEnd),
    live: r.marks?.live ?? null,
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
  const store = randomUUID().toUpperCase();
  for (const cold of [true, false]) {
    const r = await runOnce(device, cold, i, store);
    results.push(r);
    if (r.boot !== "timeout") anyLine = true;
    else if (!anyLine && results.length >= 2) {
      console.error(
        "The app wrote no benchmark line. Is the phone's build from a main with LaunchBenchmark.swift (pnpm ios:phone)?",
      );
      process.exit(1);
    }
    const x = row(r);
    console.log(
      `${x.mode} ${i + 1}: ${x.boot} at ${s(x.live)} s, last response ${s(x.lastResponse)} s, ${x.kb} KB`,
    );
    // The line comes 5 s after the room settles; give the HTTP cache a little
    // longer before the next launch kills the app.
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
  "lastResponse",
  "live",
];
console.log(
  `\nSeconds after the app process started, median of the runs that went live:`,
);
console.log(
  ["mode", "live runs", ...columns, "requests", "cached", "KB"].join("\t"),
);
for (const mode of ["cold", "warm"]) {
  const all = rows.filter((x) => x.mode === mode);
  const group = all.filter((x) => x.boot === "live");
  console.log(
    [
      mode,
      `${group.length}/${all.length}`,
      ...columns.map((c) => s(median(group.map((x) => x[c])))),
      median(group.map((x) => x.requests)),
      median(group.map((x) => x.cached)),
      median(group.map((x) => x.kb)),
    ].join("\t"),
  );
}
for (const x of rows.filter((x) => x.boot !== "live"))
  console.log(`A ${x.mode} run ended in ${x.boot}, left out of the medians.`);
const late = rows.filter((x) => x.coverTimeout != null).length;
if (late)
  console.log(
    `${late} run(s) passed the 10 s cover limit, so the page showed before the room.`,
  );
console.log(`\nEvery line: ${out}`);
const missing = ["cold", "warm"].filter(
  (mode) => !rows.some((x) => x.mode === mode && x.boot === "live"),
);
if (missing.length) {
  console.error(`No ${missing.join(" or ")} run went live.`);
  process.exit(1);
}
