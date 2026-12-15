import type { Source } from "./world";

const ZAMIMG = "https://wow.zamimg.com/images";

export const iconUrl = (name: string, size: "small" | "medium" = "medium") => `${ZAMIMG}/wow/icons/${size}/${name}.jpg`;
export const UNKNOWN_ICON = iconUrl("inv_misc_questionmark");
export const zoneMapUrl = (zone: number) => `${ZAMIMG}/wow/classicplus/maps/enus/zoom/${zone}.jpg`;
export const mapperPinUrl = (color: string) => `${ZAMIMG}/Mapper/pin-${color}.png`;
export const wowheadUrl = (type: "item" | "npc" | "object", id: number) => `https://www.wowhead.com/forever/${type}=${id}`;

/** Mobs, nodes and pools have a Wowhead page; a fishing area does not. */
export const sourceUrl = (source: Source) =>
  source.kind === "fish" ? undefined : wowheadUrl(source.kind === "mob" ? "npc" : "object", source.id);
