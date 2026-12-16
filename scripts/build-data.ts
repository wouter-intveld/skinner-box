// Writes public/data/world.json and one spawn file per zone. With --if-stale it stops early while the hash of its
// inputs still matches the generated data.

import { existsSync, readFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import { loadAzerothAngler } from "./sources/azerothAngler";
import { loadClassicDb } from "./sources/classicDb";
import { loadForeverDb } from "./sources/foreverDb";
import { loadPfQuest } from "./sources/pfQuest";
import { loadWago } from "./sources/wago";
import { build } from "./world/build";
import { checkFloors } from "./world/floors";

const OUT = "public/data/world.json";
const SPAWNS_DIR = "public/data/spawns";
const FINGERPRINT = ".cache/world-inputs.sha256";
/** Everything the build reads from the repository. The Dockerfile's data layer copies the same files. */
const INPUTS = ["scripts/build-data.ts", "scripts/sources/*.ts", "scripts/world/*.ts", "src/lib/csv.ts", "src/lib/shape.ts", "src/lib/world.ts", "data/sources/*.csv"];

/** Hash of the build's code and committed sources. Downloads are left out: they are cached by name. */
async function inputsHash(): Promise<string> {
  const hasher = new Bun.CryptoHasher("sha256");
  const files = INPUTS.flatMap((pattern) => [...new Bun.Glob(pattern).scanSync()]);
  for (const path of files.sort()) {
    hasher.update(path);
    hasher.update(await Bun.file(path).arrayBuffer());
  }
  return hasher.digest("hex");
}

const inputs = await inputsHash();
const fresh = [OUT, SPAWNS_DIR, FINGERPRINT].every((path) => existsSync(path)) && readFileSync(FINGERPRINT, "utf8") === inputs;
if (process.argv.includes("--if-stale") && fresh) {
  console.log(`${OUT} is up to date`);
} else {
  const [classic, pfQuest, wago, forever, angler] = await Promise.all([
    loadClassicDb(),
    loadPfQuest(),
    loadWago(),
    loadForeverDb(),
    loadAzerothAngler(),
  ]);
  const { world, spawns, counts, summary } = build({ classic, pfQuest, wago, forever, angler });
  checkFloors(counts);
  // Without it the output counts as stale, so a build that stops while writing runs again next time.
  await rm(FINGERPRINT, { force: true });
  await Bun.write(OUT, JSON.stringify(world));
  await rm(SPAWNS_DIR, { recursive: true, force: true });
  for (const [zone, points] of spawns) await Bun.write(`${SPAWNS_DIR}/${zone}.json`, JSON.stringify(points));
  await Bun.write(FINGERPRINT, inputs);
  console.log(`${OUT}: ${summary}`);
}
