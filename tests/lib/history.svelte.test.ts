import { expect, test } from "bun:test";
import type { PriceHistory } from "../../src/lib/history";
import { PriceHistoryLoader } from "../../src/lib/history.svelte";

const history = (t: number): PriceHistory => ({ points: [{ t, ask: 1, avg: null, sold: null }], step: 1 });

/** A loader whose requests the test answers one by one, in the order they were made. */
function heldLoader() {
  const answers: ReturnType<typeof Promise.withResolvers<PriceHistory>>[] = [];
  const loader = new PriceHistoryLoader(() => {
    const answer = Promise.withResolvers<PriceHistory>();
    answers.push(answer);
    return answer.promise;
  });
  return { loader, answers };
}

test("a late answer for the previous item does not replace the history on screen", async () => {
  const { loader, answers } = heldLoader();
  const first = loader.show(["eu-2-111"], 1, "7d");
  const second = loader.show(["eu-2-111"], 2, "7d");
  answers[1].resolve(history(2));
  await second;
  answers[0].resolve(history(1));
  await first;
  expect(loader.history).toEqual(history(2));
});

test("a new request clears the history and the error, and a late failure is dropped", async () => {
  const { loader, answers } = heldLoader();
  const failed = loader.show(["eu-2-111"], 1, "7d");
  answers[0].reject(new Error("offline"));
  await failed;
  expect(loader.error).toBe("offline");

  const stale = loader.show(["eu-2-111"], 1, "30d");
  expect(loader.error).toBeUndefined();
  const shown = loader.show(["eu-2-111"], 1, "all");
  answers[2].resolve(history(3));
  await shown;
  answers[1].reject(new Error("late"));
  await stale;
  expect(loader.error).toBeUndefined();
  expect(loader.history).toEqual(history(3));
});
