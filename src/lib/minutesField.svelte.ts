import { LIMITS } from "./prefs";
import { parseMinutes } from "./session";

type Field = { value: string };

// Typed minutes apply on Enter or blur; rejected input keeps the last valid length until fixed or Escape.
// Only a typed change is an edit: leaving an untouched, cancelled or committed field saves nothing,
// so a stale length in this tab never overwrites what another tab saved.
export function createMinutesField(current: () => number, save: (minutes: number) => void) {
  let error: string | undefined = $state();
  let pending = false;

  function commit(input: Field) {
    if (!pending) {
      error = undefined;
      input.value = String(current());
      return;
    }
    const m = parseMinutes(input.value);
    if (m === undefined) {
      error = `Enter whole minutes from ${LIMITS.sessionMinutes.min} to ${LIMITS.sessionMinutes.max}`;
      return;
    }
    pending = false;
    error = undefined;
    save(m);
    input.value = String(m);
  }

  return {
    get error() {
      return error;
    },
    input(input: Field) {
      pending = parseMinutes(input.value) !== current();
    },
    key(e: { key: string; currentTarget: Field }) {
      if (e.key === "Enter") commit(e.currentTarget);
      else if (e.key === "Escape") {
        pending = false;
        e.currentTarget.value = String(current());
        error = undefined;
      }
    },
    blur: commit,
    reset() {
      pending = false;
      error = undefined;
    },
  };
}
