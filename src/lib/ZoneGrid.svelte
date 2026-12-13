<script lang="ts">
  import Money from "./Money.svelte";
  import type { ZoneResult } from "./scoring";

  let { zones, selected, onselect }: { zones: ZoneResult[]; selected: number | undefined; onselect: (zone: number) => void } =
    $props();

  const COLLAPSED = 10;
  let showAll = $state(false);
  const top = $derived(zones[0]?.goldPerHour ?? 1);
</script>

<section class="zone-grid">
  <ol>
    {#each showAll ? zones : zones.slice(0, COLLAPSED) as z, i (z.zone.id)}
      <li>
        <button class:selected={selected === z.zone.id} onclick={() => onselect(z.zone.id)}>
          <span class="rank">{i + 1}</span>
          <span class="name">{z.zone.name}</span>
          <span class="gph"><Money copper={z.goldPerHour} /><small>/h</small></span>
          <span class="bar" style:width="{(z.goldPerHour / top) * 100}%"></span>
        </button>
      </li>
    {/each}
  </ol>
  {#if zones.length > COLLAPSED}
    <button class="more" onclick={() => (showAll = !showAll)}>
      {showAll ? `Show top ${COLLAPSED}` : `Show all ${zones.length} zones`}
    </button>
  {/if}
</section>

<style>
  .zone-grid {
    display: grid;
    gap: 0.5rem;
  }
  ol {
    list-style: none;
    display: grid;
    grid-template-columns: repeat(5, minmax(0, 1fr));
    gap: 0.4rem;
  }
  .more {
    justify-self: start;
    padding: 0.2rem 0.4rem;
    color: var(--muted);
    font-size: 0.85rem;
  }
  .more:hover {
    color: var(--gold);
  }
  li button {
    position: relative;
    width: 100%;
    display: grid;
    grid-template-columns: auto 1fr;
    grid-template-areas: "rank name" "rank gph";
    align-items: center;
    column-gap: 0.6rem;
    row-gap: 0.1rem;
    padding: 0.45rem 0.7rem;
    border-radius: 9px;
    text-align: left;
    overflow: hidden;
    background: var(--panel);
    border: 1px solid transparent;
    transition:
      border-color 0.15s,
      background 0.15s;
  }
  li button:hover {
    border-color: var(--line);
  }
  li button.selected {
    border-color: var(--gold);
    background: var(--panel-hi);
  }
  .rank {
    grid-area: rank;
    color: var(--muted);
    font-variant-numeric: tabular-nums;
    font-size: 0.85rem;
  }
  .name {
    grid-area: name;
    font-weight: 500;
    font-size: 0.9rem;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .gph {
    grid-area: gph;
    font-size: 0.85rem;
  }
  .gph small {
    color: var(--muted);
    margin-left: 0.15em;
  }
  .bar {
    position: absolute;
    left: 0;
    bottom: 0;
    height: 2px;
    background: linear-gradient(90deg, var(--gold), transparent);
  }
  @media (max-width: 1200px) {
    ol {
      grid-template-columns: repeat(3, minmax(0, 1fr));
    }
  }
  @media (max-width: 860px) {
    ol {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }
</style>
