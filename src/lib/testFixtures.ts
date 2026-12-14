import type { Mob } from "./world";

/** A synthetic level 50-52 mob in Winterspring (zone 618), shared by the farm view and navigation tests. */
export const mob = (id: number): Mob => ({ kind: "mob", id, name: `mob ${id}`, zones: [[618, 4]], loot: [], refs: [], level: [50, 52], elite: false, hostile: true, coin: 0 });
