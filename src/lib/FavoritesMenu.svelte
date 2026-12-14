<script lang="ts">
  import { tick } from "svelte";
  import { describeFavorite } from "./favorites";
  import type { FavoriteList, Unsaved } from "./favorites.svelte";
  import type { FarmView } from "./farmView";
  import { isPlainClick } from "./navigation.svelte";
  import type { World } from "./world";

  let { favorites, world, ongo }: { favorites: FavoriteList; world: World; ongo: (view: FarmView) => void } = $props();

  const UNSAVED: Record<Unsaved, string> = {
    blocked: "This browser blocks saving, so favorite changes last only until this tab closes.",
    failed: "Favorites could not be saved, so changes last only until this tab closes.",
    newer: "A newer Skinner Box saved these favorites, so changes here are not saved.",
  };

  let open = $state(false);
  let toggle: HTMLButtonElement | undefined = $state();
  let panel: HTMLElement | undefined = $state();
  const entries = $derived(favorites.views.map((query) => describeFavorite(query, world)));

  function close() {
    open = false;
    toggle?.focus();
  }

  async function remove(index: number, query: string) {
    favorites.set(query, false);
    await tick();
    // Focus moves to the row that took this one's place, else the row above, else back to the toggle.
    const buttons = panel?.querySelectorAll<HTMLButtonElement>(".remove");
    const next = buttons?.length ? buttons[Math.min(index, buttons.length - 1)] : toggle;
    next?.focus();
  }

  function onkeydown(e: KeyboardEvent) {
    if (!open || e.key !== "Escape") return;
    const target = e.target as Node;
    if (target !== toggle && !panel?.contains(target)) return;
    e.preventDefault();
    close();
  }
</script>

<svelte:window {onkeydown} />

<button
  bind:this={toggle}
  type="button"
  class="toggle"
  aria-expanded={open}
  aria-controls="favorites-panel"
  onclick={() => (open = !open)}
>
  <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1.8l1.9 3.9 4.3.6-3.1 3 .7 4.3L8 11.6l-3.8 2 .7-4.3-3.1-3 4.3-.6z" /></svg>
  Favorites
  {#if favorites.views.length}<span class="count">{favorites.views.length}</span>{/if}
</button>
<p class="unsaved" role="status">{favorites.unsaved ? UNSAVED[favorites.unsaved] : ""}</p>

{#if open}
  <section id="favorites-panel" class="panel" aria-label="Saved farms" bind:this={panel}>
    {#if entries.length === 0}
      <p class="empty">No saved farms yet. Use Save farm next to a zone or target to keep it here, in this browser only.</p>
    {:else}
      <ul>
        {#each entries as entry, i (entry.query)}
          <li>
            {#if entry.available}
              <a
                class="open"
                href={entry.query}
                onclick={(e) => {
                  if (!isPlainClick(e)) return;
                  e.preventDefault();
                  close();
                  ongo(entry.view);
                }}
              >
                <span class="title">
                  {#if entry.view.view === "ranked" && entry.view.zone !== null}
                    <strong>{entry.place}</strong><span class="place">· {entry.title}</span>
                  {:else}
                    <strong>{entry.title}</strong><span class="place">· {entry.place}</span>
                  {/if}
                </span>
                <span class="detail">{entry.detail}</span>
              </a>
            {:else}
              <button type="button" class="open" disabled>
                <span class="title"><code>{entry.query}</code></span>
                <span class="detail">Not in the current game data, so it cannot open</span>
              </button>
            {/if}
            <button
              type="button"
              class="remove"
              aria-label="Remove {entry.available ? `${entry.title}, ${entry.detail}, ${entry.place}` : entry.query}"
              title="Remove from favorites"
              onclick={() => remove(i, entry.query)}
            >
              <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4.5 4.5l7 7M11.5 4.5l-7 7" /></svg>
            </button>
          </li>
        {/each}
      </ul>
    {/if}
  </section>
{/if}

<style>
  .toggle {
    display: inline-flex;
    align-items: center;
    gap: 0.4rem;
    padding: 0.4rem 0.8rem;
    border: 1px solid var(--line);
    border-radius: 8px;
    color: var(--muted);
    font-size: 0.9rem;
  }
  .toggle:hover,
  .toggle[aria-expanded="true"] {
    border-color: var(--gold);
    color: var(--gold);
  }
  .count {
    min-width: 1.3rem;
    padding: 0 0.35rem;
    border-radius: 999px;
    background: var(--panel-hi);
    color: var(--text);
    font-size: 0.75rem;
    text-align: center;
  }
  .unsaved {
    flex-basis: 100%;
    color: var(--gold);
    font-size: 0.8rem;
  }
  .unsaved:empty {
    display: none;
  }
  .panel {
    flex-basis: 100%;
    min-width: 0;
    padding: 0.4rem;
    background: var(--panel);
    border: 1px solid var(--line);
    border-radius: 12px;
  }
  .empty {
    padding: 0.5rem 0.6rem;
    color: var(--muted);
    font-size: 0.85rem;
  }
  ul {
    display: grid;
    gap: 0.2rem;
    list-style: none;
  }
  li {
    display: flex;
    align-items: center;
    gap: 0.3rem;
  }
  .open {
    flex: 1;
    min-width: 0;
    display: grid;
    gap: 0.1rem;
    padding: 0.4rem 0.6rem;
    border-radius: 8px;
    text-align: left;
  }
  a.open:hover {
    background: var(--panel-hi);
    text-decoration: none;
  }
  .open:disabled {
    cursor: default;
  }
  .title {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 0.2rem 0.5rem;
    font-size: 0.9rem;
  }
  strong {
    font-weight: 600;
  }
  code {
    color: var(--muted);
    overflow-wrap: anywhere;
  }
  .place {
    color: var(--gold);
    font-size: 0.75rem;
  }
  .detail {
    color: var(--muted);
    font-size: 0.8rem;
  }
  .remove {
    display: inline-flex;
    flex: none;
    align-items: center;
    justify-content: center;
    width: 1.75rem;
    height: 1.75rem;
    border-radius: 6px;
    color: var(--muted);
  }
  .remove:hover {
    color: var(--gold);
    background: var(--panel-hi);
  }
  .toggle:focus-visible,
  .open:focus-visible,
  .remove:focus-visible {
    outline: 2px solid var(--gold);
    outline-offset: 1px;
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
</style>
