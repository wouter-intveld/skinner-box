<script lang="ts">
  import { tick } from "svelte";
  import type { Tour, TourStop } from "./tour.svelte";

  let { tour }: { tour: Tour } = $props();

  const TEXT: Record<TourStop, { title: string; body: string }> = {
    market: {
      title: "Pick your auction house",
      body: "Every amount here uses the prices of one auction house. Choose your region, ruleset and faction.",
    },
    farm: {
      title: "Choose what you farm",
      body: "Pick mobs, skinning, herbs, ore or fishing, then enter your level or skill so you only see zones you can farm.",
    },
    pace: {
      title: "Set your pace",
      body: "How much you get through in an hour. Gold per hour depends on it, so set it to what you really manage.",
    },
    results: {
      title: "Find the best zone",
      body: "The best zone comes first. Click a zone for its map and loot, or use the search at the top to find where to farm an item or mob.",
    },
  };

  let card: HTMLElement | undefined = $state();
  let nextButton: HTMLButtonElement | undefined = $state();

  $effect(() => {
    if (tour.stop) document.querySelector(".tour-stop")?.scrollIntoView({ block: "nearest" });
  });

  async function back() {
    tour.back();
    await tick();
    // The first step has no Back button to keep the focus.
    if (tour.step === 1) nextButton?.focus();
  }

  export async function focus() {
    await tick();
    card?.focus({ preventScroll: true });
  }

  function onkeydown(e: KeyboardEvent) {
    if (!tour.stop || e.key !== "Escape") return;
    // An open menu or search list closes first; its own listener may run after this one.
    setTimeout(() => {
      if (!e.defaultPrevented) tour.end();
    });
  }
</script>

<svelte:window {onkeydown} />

<div aria-live="polite">
  {#if tour.stop}
    {@const text = TEXT[tour.stop]}
    <div class="card" role="dialog" aria-labelledby="tour-title" aria-describedby="tour-body" tabindex="-1" bind:this={card}>
      <p class="step">Step {tour.step} of {tour.steps}</p>
      <h2 id="tour-title">{text.title}</h2>
      <p id="tour-body">{text.body}</p>
      <div class="actions">
        {#if tour.step < tour.steps}<button type="button" class="skip" onclick={() => tour.end()}>Skip</button>{/if}
        {#if tour.step > 1}<button type="button" onclick={back}>Back</button>{/if}
        <button type="button" class="next" bind:this={nextButton} onclick={() => tour.next()}>
          {tour.step < tour.steps ? "Next" : "Done"}
        </button>
      </div>
    </div>
  {/if}
</div>

<style>
  /* Several elements can share a stop; the card then points at the last one, so it covers none of them. */
  :global(.tour-stop) {
    anchor-name: --tour-stop;
    outline: 2px solid var(--gold);
    outline-offset: 4px;
    border-radius: 7px;
    /* Leaves the card room on either side when the stop scrolls into view. */
    scroll-margin-block: 15rem;
  }
  /* Without a stop on screen, or anchor positioning in the browser, the card stays in the corner. */
  .card {
    position: fixed;
    inset: auto 1rem 1rem auto;
    z-index: 60;
    width: min(21rem, calc(100vw - 2rem));
    padding: 1rem 1.1rem;
    background: var(--panel-hi);
    border: 1px solid var(--gold);
    border-radius: 12px;
    box-shadow: 0 12px 32px rgb(0 0 0 / 0.55);
    font-size: 0.9rem;
    line-height: 1.45;
  }
  @supports (position-area: bottom) {
    /* Any inset but auto would pull the card away from its stop. */
    :global(body:has(.tour-stop)) .card {
      inset: auto;
      position-anchor: --tour-stop;
      position-area: bottom span-all;
      position-try-fallbacks: flip-block;
      margin: 0.8rem;
    }
  }
  .card:focus {
    outline: none;
  }
  .step {
    color: var(--muted);
    font-size: 0.75rem;
  }
  h2 {
    margin: 0.1rem 0 0.35rem;
    font-family: var(--display);
    font-size: 1.1rem;
    color: var(--gold);
  }
  .actions {
    display: flex;
    justify-content: flex-end;
    gap: 0.4rem;
    margin-top: 0.9rem;
  }
  .actions button {
    padding: 0.4rem 0.9rem;
    border-radius: 7px;
  }
  .actions button:focus-visible {
    outline: 2px solid var(--text);
    outline-offset: 2px;
  }
  .skip {
    margin-right: auto;
    color: var(--muted);
  }
  .actions .next {
    background: var(--gold);
    color: #1a1406;
    font-weight: 600;
  }
</style>
