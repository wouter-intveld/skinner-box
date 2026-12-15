import { errorText } from "./errors";
import type { ZoneSpawns } from "./world";

export type SpawnRequests = (zone: number) => Promise<ZoneSpawns>;

/** One request per zone, shared by every loader given the result; a failed request is forgotten so the zone can be retried. */
export function spawnRequests(): SpawnRequests {
  const requests = new Map<number, Promise<ZoneSpawns>>();
  return (zone) => {
    let pending = requests.get(zone);
    if (!pending) {
      pending = fetch(`/data/spawns/${zone}.json`).then((r) => {
        if (!r.ok) throw new Error(`spawns for zone ${zone}: HTTP ${r.status}`);
        return r.json();
      });
      pending.catch(() => requests.delete(zone));
      requests.set(zone, pending);
    }
    return pending;
  };
}

/** Every map shares one cache. */
const shared = spawnRequests();

/**
 * The spawn points of the zone one map shows. Each result carries its zone, so the previous zone's points
 * never show while the next one loads, and a late response for a zone no longer shown is dropped.
 */
export class ZoneSpawnLoader {
  #request: SpawnRequests;
  #zone: number | undefined;
  #loaded: { zone: number; spawns: ZoneSpawns } | undefined = $state.raw();
  #failed: { zone: number; message: string } | undefined = $state.raw();

  constructor(request: SpawnRequests = shared) {
    this.#request = request;
  }

  show(zone: number): Promise<void> {
    this.#zone = zone;
    return this.#request(zone).then(
      (spawns) => {
        if (this.#zone !== zone) return;
        this.#loaded = { zone, spawns };
        this.#failed = undefined;
      },
      (e) => {
        if (this.#zone === zone) this.#failed = { zone, message: errorText(e) };
      },
    );
  }

  spawns(zone: number): ZoneSpawns {
    return this.#loaded?.zone === zone ? this.#loaded.spawns : {};
  }

  error(zone: number): string | undefined {
    return this.#failed?.zone === zone ? this.#failed.message : undefined;
  }
}
