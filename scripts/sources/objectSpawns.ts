// How often classic-db lets each object appear. Most spawns share a limit: a pool or spawn group has many spots and
// keeps only a few of them up, and one spot can pick between several objects.

import { rows } from "./sql";

const OBJECT_GROUP = 1;
/** What classic-db gives every pooled spawn in the open world, from Copper to Rich Thorium: a placeholder, not a researched time. */
const PLACEHOLDER_SECONDS = 300;
/** The middle of 5 to 10 minutes, the most common researched time, for objects that only have the placeholder. */
const COMMON_SECONDS = 450;
/** Eastern Kingdoms and Kalimdor. In dungeons nodes come back with the reset, after a day or a week. */
const OPEN_WORLD = new Set([0, 1]);

export interface Appearance {
  /** Name of the pool or group, which names its zone. */
  place: string;
  object: number;
  /** Times the object appears in an hour when it is taken every time. */
  perHour: number;
}

/** The share of time each member is up when `limit` of them are. Members without a chance split what the others leave. */
function sharesUp(limit: number, chances: number[]): number[] {
  const given = chances.reduce((sum, c) => sum + c, 0);
  if (limit !== 1 || given === 0) return chances.map(() => Math.min(1, limit / chances.length));
  const free = chances.filter((c) => c === 0).length;
  return chances.map((c) => (c || Math.max(0, 100 - given) / free) / 100);
}

function grouped<T>(list: T[], key: (item: T) => number): Map<number, T[]> {
  const groups = new Map<number, T[]>();
  for (const item of list) {
    const group = groups.get(key(item));
    if (group) group.push(item);
    else groups.set(key(item), [item]);
  }
  return groups;
}

const correctSpelling = (place: string) => place.replace("Stranglehorn", "Stranglethorn").replace(/Swamp of Sorrow\b/, "Swamp of Sorrows");

/** `entries` names the objects a spawn without one of its own picks from. Spawns outside pools and groups name no zone and are left out. */
export function objectAppearances(sql: string, entries: Map<number, number[]>): Appearance[] {
  const spawns = new Map(
    rows(sql, "gameobject", ["guid", "id", "map", "spawntimesecsmin", "spawntimesecsmax"]).filter((r) => OPEN_WORLD.has(Number(r.map))).map((r) => {
      const seconds = (Number(r.spawntimesecsmin) + Number(r.spawntimesecsmax)) / 2 || PLACEHOLDER_SECONDS;
      const objects = Number(r.id) ? [Number(r.id)] : (entries.get(Number(r.guid)) ?? []);
      return [Number(r.guid), { objects, seconds }];
    }),
  );
  const found: Appearance[] = [];
  const add = (place: string, object: number, perHour: number) => found.push({ place: correctSpelling(place), object, perHour });

  // Respawns per hour of each object in the groups, whose times are researched.
  const researched = new Map<number, number[]>();
  const choices = grouped(rows(sql, "spawn_group_entry", ["Id", "Entry", "Chance"]), (r) => Number(r.Id));
  const groupSpots = grouped(rows(sql, "spawn_group_spawn", ["Id", "Guid"]), (r) => Number(r.Id));
  for (const g of rows(sql, "spawn_group", ["Id", "Name", "Type", "MaxCount", "WorldState", "WorldStateExpression"])) {
    // A group tied to a world state only spawns during the event that sets it.
    if (Number(g.Type) !== OBJECT_GROUP || Number(g.WorldState) || Number(g.WorldStateExpression)) continue;
    const spots = groupSpots.get(Number(g.Id)) ?? [];
    const up = Number(g.MaxCount) ? Math.min(1, Number(g.MaxCount) / spots.length) : 1;
    const picks = choices.get(Number(g.Id)) ?? [];
    const shares = sharesUp(1, picks.map((p) => Number(p.Chance)));
    for (const { Guid } of spots) {
      const spawn = spawns.get(Number(Guid));
      if (!spawn) continue;
      const perHour = 3600 / spawn.seconds;
      const objects = picks.length ? picks.map((p) => Number(p.Entry)) : spawn.objects;
      objects.forEach((object, i) => {
        add(String(g.Name), object, up * perHour * (picks.length ? shares[i] : 1 / objects.length));
        researched.set(object, [...(researched.get(object) ?? []), perHour]);
      });
    }
  }

  const pooledPerHour = (object: number, seconds: number) => {
    if (seconds !== PLACEHOLDER_SECONDS) return 3600 / seconds;
    const known = researched.get(object) ?? [3600 / COMMON_SECONDS];
    return known.reduce((sum, n) => sum + n, 0) / known.length;
  };
  const pools = new Map(
    rows(sql, "pool_template", ["entry", "max_limit", "description"]).map((r) => [Number(r.entry), { limit: Number(r.max_limit), place: String(r.description) }]),
  );
  const nesting = rows(sql, "pool_pool", ["pool_id", "mother_pool"]).map((r) => ({ pool: Number(r.pool_id), mother: Number(r.mother_pool) }));
  const motherOf = new Map(nesting.map((n) => [n.pool, n.mother]));
  const children = grouped(nesting, (n) => n.mother);
  const members = rows(sql, "pool_gameobject", ["guid", "pool_entry", "chance"]).map((r) => ({ guid: Number(r.guid), pool: Number(r.pool_entry), chance: Number(r.chance) }));
  for (const [id, spots] of grouped(members, (m) => m.pool)) {
    const own = pools.get(id);
    const motherId = motherOf.get(id);
    const mother = motherId === undefined ? undefined : pools.get(motherId);
    const place = mother?.place ?? own?.place;
    if (!place) continue;
    const active = mother ? Math.min(1, mother.limit / children.get(motherId!)!.length) : 1;
    const shares = sharesUp(own?.limit ?? 1, spots.map((s) => s.chance));
    spots.forEach(({ guid }, i) => {
      const spawn = spawns.get(guid);
      for (const object of spawn?.objects ?? []) add(place, object, (active * shares[i] * pooledPerHour(object, spawn!.seconds)) / spawn!.objects.length);
    });
  }
  return found;
}
