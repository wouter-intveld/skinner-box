<script lang="ts">
  import { favoriteQuery } from "./favorites";
  import { getFavorites } from "./favorites.svelte";
  import { encodeFarmQuery, type FarmView } from "./farmView";
  import { isPlainClick } from "./navigation.svelte";

  let { view, displayedZone, ongo }: {
    view: FarmView;
    displayedZone: number | null;
    ongo: (view: FarmView) => void;
  } = $props();

  const query = $derived(encodeFarmQuery(view));
  const url = $derived(`${location.origin}${location.pathname}${query}`);
  const automatic = $derived({ ...view, zone: null });
  const favorites = getFavorites();
  const favorite = $derived(favoriteQuery(view, displayedZone));
  const saved = $derived(favorites.has(favorite));

  // A result belongs to the link it copied, so it disappears once the view changes.
  let copied: { query: string; ok: boolean } | undefined = $state();
  const result = $derived(copied?.query === query ? copied : undefined);

  async function copy() {
    const link = { query, url };
    try {
      await navigator.clipboard.writeText(link.url);
      copied = { query: link.query, ok: true };
    } catch {
      // Denied permission, or no Clipboard API outside a secure context.
      copied = { query: link.query, ok: false };
    }
  }

  function selectAll(input: HTMLInputElement) {
    input.focus();
    input.select();
  }
</script>

<div class="farm-actions">
  {#if view.zone !== null}
    <a
      class="action"
      href={encodeFarmQuery(automatic)}
      onclick={(e) => {
        if (!isPlainClick(e)) return;
        e.preventDefault();
        ongo(automatic);
      }}>Follow top result</a
    >
  {/if}
  <button type="button" class="action" class:saved aria-pressed={saved} onclick={() => favorites.set(favorite, !saved)}>
    <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1.8l1.9 3.9 4.3.6-3.1 3 .7 4.3L8 11.6l-3.8 2 .7-4.3-3.1-3 4.3-.6z" /></svg>
    {saved ? "Remove farm" : "Save farm"}
  </button>
  <button type="button" class="action" onclick={copy}>
    <svg viewBox="0 0 16 16" aria-hidden="true"
      ><path d="M6.5 9.5l3-3M7 4.5l1.3-1.3a2.5 2.5 0 013.5 3.5L10.5 8M9 11.5l-1.3 1.3a2.5 2.5 0 01-3.5-3.5L5.5 8" /></svg
    >
    Copy link
  </button>
  <p class="result" role="status">
    {#if result}{result.ok ? "Link copied" : "Copying was blocked. Copy the link below instead."}{/if}
  </p>
  {#if result && !result.ok}
    <input class="fallback" readonly value={url} aria-label="Link to this farm" {@attach selectAll} onfocus={(e) => e.currentTarget.select()} />
  {/if}
</div>

<style>
  .farm-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.4rem 0.6rem;
  }
  .action {
    display: inline-flex;
    align-items: center;
    gap: 0.4rem;
    padding: 0.3rem 0.8rem;
    border: 1px solid var(--line);
    border-radius: 7px;
    color: var(--muted);
    font-size: 0.85rem;
  }
  .action:hover,
  .saved {
    border-color: var(--gold);
    color: var(--gold);
    text-decoration: none;
  }
  .saved svg {
    fill: currentColor;
  }
  .action:focus-visible,
  .fallback:focus-visible {
    outline: 2px solid var(--gold);
    outline-offset: 2px;
  }
  svg {
    width: 14px;
    height: 14px;
    fill: none;
    stroke: currentColor;
    stroke-width: 1.5;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  .result {
    color: var(--muted);
    font-size: 0.8rem;
  }
  .result:empty {
    display: none;
  }
  .fallback {
    flex-basis: 100%;
    width: 100%;
    max-width: 30rem;
    font: inherit;
    font-size: 0.85rem;
    color: var(--text);
    background: var(--bg);
    border: 1px solid var(--line);
    border-radius: 7px;
    padding: 0.35rem 0.5rem;
  }
</style>
