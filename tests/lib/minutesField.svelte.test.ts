import { beforeEach, expect, test } from "bun:test";
import { createMinutesField } from "../../src/lib/minutesField.svelte";
import { parsePrefs } from "../../src/lib/prefs";
import { createSettings } from "../../src/lib/settings.svelte";

let raw: string;
let reads = 0;
let writes = 0;
const storage = {
  getItem() {
    reads++;
    return raw;
  },
  setItem(_key: string, value: string) {
    writes++;
    raw = value;
  },
};
const stored = () => parsePrefs(raw).sessionMinutes;

let tab: ReturnType<typeof createSettings>;
let field: ReturnType<typeof createMinutesField>;
let input: { value: string };
// This tab opened with 45 minutes; another tab has since saved 30, which this tab does not follow.
beforeEach(() => {
  raw = JSON.stringify({ ...parsePrefs(null), sessionMinutes: 45 });
  tab = createSettings(storage);
  createSettings(storage).set("sessionMinutes", 30);
  field = createMinutesField(() => tab.live.sessionMinutes, (m) => tab.set("sessionMinutes", m));
  input = { value: String(tab.live.sessionMinutes) };
  reads = 0;
  writes = 0;
});

const type = (value: string) => {
  input.value = value;
  field.input(input);
};
const press = (key: string) => field.key({ key, currentTarget: input });

test("tabbing out of an untouched field leaves another tab's saved length alone", () => {
  press("Tab");
  field.blur(input);
  expect({ reads, writes, stored: stored(), live: tab.live.sessionMinutes }).toEqual({ reads: 0, writes: 0, stored: 30, live: 45 });
});

test("Escape cancels the typed length, so leaving the field afterwards saves nothing", () => {
  type("20");
  press("Escape");
  expect(input.value).toBe("45");
  field.blur(input);
  expect({ reads, writes, stored: stored(), live: tab.live.sessionMinutes }).toEqual({ reads: 0, writes: 0, stored: 30, live: 45 });
});

test("Enter commits a typed length once, and the blur that follows does not commit it again", () => {
  type("50");
  press("Enter");
  field.blur(input);
  expect({ reads, writes, stored: stored(), live: tab.live.sessionMinutes }).toEqual({ reads: 1, writes: 1, stored: 50, live: 50 });
});

test("an invalid length shows an error on blur and keeps the last valid length", () => {
  type("0");
  field.blur(input);
  expect(field.error).toBe("Enter whole minutes from 1 to 1440");
  expect({ reads, writes, stored: stored(), live: tab.live.sessionMinutes }).toEqual({ reads: 0, writes: 0, stored: 30, live: 45 });
});
