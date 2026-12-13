const ZAMIMG = "https://wow.zamimg.com/images";

export const iconUrl = (name: string, size: "small" | "medium" = "medium") => `${ZAMIMG}/wow/icons/${size}/${name}.jpg`;
export const UNKNOWN_ICON = iconUrl("inv_misc_questionmark");
export const zoneMapUrl = (zone: number) => `${ZAMIMG}/wow/classic/maps/enus/zoom/${zone}.jpg`;
export const mapperPinUrl = (color: string) => `${ZAMIMG}/Mapper/pin-${color}.png`;
export const wowheadUrl = (type: "item" | "npc" | "object", id: number) => `https://www.wowhead.com/forever/${type}=${id}`;
