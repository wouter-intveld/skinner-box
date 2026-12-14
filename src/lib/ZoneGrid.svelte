<script module lang="ts">
  /** Collapsed, the grid lists this many zones. */
  export const COLLAPSED = 10;
</script>

<script lang="ts">
  import Money from "./Money.svelte";
  import { isPlainClick } from "./navigation.svelte";
  import { incomePerHour, type IncomeMode, type ZoneResult } from "./scoring";
  import { forSession } from "./session";

  let {
    zones,
    mode,
    minutes,
    selected,
    href,
    onselect,
    compared,
    full,
    oncompare,
    showAll = $bindable(false),
  }: {
    /** Already in the order of `mode`. */
    zones: ZoneResult[];
    mode: IncomeMode;
    minutes: number;
    selected: number | undefined;
    href: (zone: number) => string;
    onselect: (zone: number) => void;
    /** Picked zones among these results, in pick order. App shows the count and Clear for every pick. */
    compared: readonly number[];
    /** Whether the picks, including any these results lack, already reach the limit. */
    full: boolean;
    oncompare: (zone: number) => void;
    /** Whether every zone is listed rather than the top COLLAPSED; bound so App can tell which picks show a checkbox. */
    showAll?: boolean;
  } = $props();

  const METRICS: Record<IncomeMode, string> = { expected: "Expected income", frequent: "Frequent items + coin" };
  const top = $derived(zones.length ? incomePerHour(zones[0], mode) : 0);
  // When the best zone earns nothing, every bar is empty rather than a division by zero.
  const width = (z: ZoneResult) => (top > 0 ? (incomePerHour(z, mode) / top) * 100 : 0);
  const selectedRank = $derived(zones.findIndex((z) => z.zone.id === selected));

  // A selection beyond the top ten, from a link or history, must be visible.
  $effect(() => {
    if (selectedRank >= COLLAPSED) showAll = true;
  });
</script>

<section class="zone-grid" aria-labelledby="zone-grid-metric">
  <p class="metric" id="zone-grid-metric">Zones ranked by <strong>{METRICS[mode]}</strong>, earnings in {minutes} min</p>
  <ol>
    {#each showAll ? zones : zones.slice(0, COLLAPSED) as z, i (z.zone.id)}
      {@const picked = compared.includes(z.zone.id)}
      <li>
        <a
          href={href(z.zone.id)}
          class:selected={selected === z.zone.id}
          aria-current={selected === z.zone.id ? "true" : undefined}
          onclick={(e) => {
            if (!isPlainClick(e)) return;
            e.preventDefault();
            onselect(z.zone.id);
          }}
        >
          <span class="rank">{i + 1}</span>
          <span class="name">{z.zone.name}</span>
          <span class="earnings"><Money copper={forSession(incomePerHour(z, mode), minutes)} /> <small>in {minutes} min</small></span>
          <span class="bar" style:width="{width(z)}%"></span>
        </a>
        <label class="compare" class:picked>
          <input
            id="compare-{z.zone.id}"
            type="checkbox"
            checked={picked}
            disabled={full && !picked}
            aria-describedby="compare-status"
            onchange={() => oncompare(z.zone.id)}
          />
          <span class="visually-hidden">Compare {z.zone.name}</span>
        </label>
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
  .metric {
    color: var(--muted);
    font-size: 0.85rem;
  }
  .metric strong {
    color: var(--gold);
    font-weight: 600;
  }
  li {
    position: relative;
  }
  /* A sibling of the zone link, laid over its corner, so ticking it never follows the link. */
  .compare {
    position: absolute;
    top: 0.2rem;
    right: 0.2rem;
    display: grid;
    place-items: center;
    width: 1.6rem;
    height: 1.6rem;
    cursor: pointer;
  }
  .compare input {
    margin: 0;
    accent-color: var(--gold);
    cursor: inherit;
  }
  .compare input:disabled {
    cursor: not-allowed;
  }
  .compare:not(.picked) input:not(:focus-visible) {
    opacity: 0.55;
  }
  .compare input:focus-visible {
    outline: 2px solid var(--gold);
    outline-offset: 2px;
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
  li a {
    position: relative;
    width: 100%;
    display: grid;
    grid-template-columns: auto 1fr;
    grid-template-areas: "rank name" "rank earnings";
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
  li a:hover {
    border-color: var(--line);
    text-decoration: none;
  }
  li a:focus-visible,
  .more:focus-visible {
    outline: 2px solid var(--gold);
    outline-offset: 2px;
  }
  li a.selected {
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
    padding-right: 1.4rem;
    font-weight: 500;
    font-size: 0.9rem;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .earnings {
    grid-area: earnings;
    font-size: 0.85rem;
  }
  .earnings small {
    color: var(--muted);
    white-space: nowrap;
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
  @media (max-width: 480px) {
    .earnings small {
      display: block;
    }
  }
</style>
