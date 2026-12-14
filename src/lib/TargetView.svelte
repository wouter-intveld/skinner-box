<script lang="ts">
  import LootTable from "./LootTable.svelte";
  import Money from "./Money.svelte";
  import Pin from "./Pin.svelte";
  import { TOP_SOURCES } from "./Pin.svelte";
  import PriceChart from "./PriceChart.svelte";
  import { errorText } from "./errors";
  import { fetchHistory, type HistoryRange, type PriceHistory } from "./history";
  import Workspace from "./Workspace.svelte";
  import ZoneMap from "./ZoneMap.svelte";
  import { describeSource, formatOdds } from "./format";
  import type { PriceBook } from "./prices";
  import { itemYields, sourceLoot, sourceValuer } from "./scoring";
  import { itemSources, mobZones, targetZones, type Target, type TargetSort } from "./target";
  import { UNKNOWN_ICON, wowheadUrl } from "./urls";
  import { QUALITY_COLORS, sourceKey, type Mob, type World } from "./world";

  let {
    world,
    book,
    houses,
    target,
    sort = $bindable(),
    includeMobs = $bindable(),
    actionsPerHour,
    onclear,
    ontarget,
  }: {
    world: World;
    book: PriceBook;
    houses: string[];
    target: Target;
    sort: TargetSort;
    includeMobs: boolean;
    actionsPerHour: number;
    onclear: () => void;
    ontarget: (target: Target) => void;
  } = $props();

  let selectedZone: number | undefined = $state();
  let highlight: string | undefined = $state();

  const SHOWN_DROPS = 12;
  const RANGES: { range: HistoryRange; label: string }[] = [
    { range: "7d", label: "7d" },
    { range: "30d", label: "30d" },
    { range: "all", label: "All" },
  ];

  let historyRange: HistoryRange = $state("7d");
  let history: PriceHistory | undefined = $state.raw();
  let historyError: string | undefined = $state();
  let historyRequest = 0;

  $effect(() => {
    if (target.kind !== "item" || houses.length === 0) return;
    const request = ++historyRequest;
    history = undefined;
    historyError = undefined;
    fetchHistory(houses, target.id, historyRange)
      .then((h) => {
        if (request === historyRequest) history = h;
      })
      .catch((e) => {
        if (request === historyRequest) historyError = errorText(e);
      });
  });
  const item = $derived(target.kind === "item" ? world.items[target.id] : undefined);
  const mob = $derived(
    target.kind === "mob" ? world.sources.find((s): s is Mob => s.kind === "mob" && s.id === target.id) : undefined,
  );
  const found = $derived(target.kind === "item" ? itemSources(world, target.id) : []);
  // Mobs are opt-in only for items herb or ore nodes also yield; anything else only drops from mobs.
  const fromNodes = $derived(found.some((s) => s.source.kind !== "mob"));
  const zones = $derived(
    target.kind === "item" ? targetZones(world, found, sort, includeMobs || !fromNodes) : mobZones(world, target.id),
  );
  const detail = $derived(zones.find((z) => z.zone.id === selectedZone) ?? zones[0]);
  const value = $derived(sourceValuer(world, book.prices));
  const shares = $derived(
    (detail?.sources ?? []).map(({ source, spawns }) => ({ source, spawns, perAction: value(source) })),
  );
  const mobDrops = $derived(
    mob ? itemYields(new Map(sourceLoot(mob, world)), world, book.prices, actionsPerHour).slice(0, SHOWN_DROPS) : [],
  );
  const ranks = $derived(new Map((detail?.sources ?? []).slice(0, TOP_SOURCES).map((s, i) => [sourceKey(s.source), i])));

  const perHour = (perAction: number) => {
    const n = perAction * actionsPerHour;
    return n < 0.1 ? "<0.1" : n.toFixed(n < 10 ? 1 : 0);
  };
</script>

<article class="target">
  <button class="back" onclick={onclear}>← Back to zones</button>
  <div class="head">
    <div class="title">
      {#if mob}
        <span class="mob-pin"><Pin source={mob} /></span>
        <div>
          <span class="label">Target farm · mob · {describeSource(mob)}</span>
          <h2 style:color={mob.hostile ? "#ff6060" : "#ffd100"}>{mob.name}</h2>
        </div>
      {:else if item}
        <img src={book.icons.get(target.id) ?? UNKNOWN_ICON} alt="" />
        <div>
          <span class="label">Target farm</span>
          <h2 style:color={QUALITY_COLORS[item.quality]}>{item.name}</h2>
        </div>
      {/if}
    </div>
    <div class="actions">
      {#if target.kind === "item"}
        <div class="toggle" role="radiogroup" aria-label="Rank zones by">
          <button role="radio" aria-checked={sort === "spawns"} class:on={sort === "spawns"} onclick={() => (sort = "spawns")}>Most spawns</button>
          <button role="radio" aria-checked={sort === "rate"} class:on={sort === "rate"} onclick={() => (sort = "rate")}>Most per hour</button>
        </div>
        {#if fromNodes}
          <label class="mobs"><input type="checkbox" bind:checked={includeMobs} /> Include mobs</label>
        {/if}
      {/if}
    </div>
  </div>

  {#if !detail}
    <p class="empty">
      {target.kind === "mob"
        ? "No open-world spawns are known for this mob."
        : "Nothing in the open world drops or yields this item."}
    </p>
  {:else}
    <Workspace>
      {#snippet side()}
        <h3>Zones · {zones.length}</h3>
        <ol class="zones">
          {#each zones as z, i (z.zone.id)}
            <li>
              <button class:selected={detail.zone.id === z.zone.id} onclick={() => (selectedZone = z.zone.id)}>
                <span class="rank">{i + 1}</span>
                <span class="zone">
                  <strong>{z.zone.name}</strong>
                  {#if target.kind === "item"}
                    <small>{z.sources.slice(0, 3).map((s) => s.source.name).join(", ")}{z.sources.length > 3 ? ` +${z.sources.length - 3}` : ""}</small>
                  {/if}
                </span>
                <span class="num"><strong>{z.spawns}</strong><small>spawns</small></span>
                {#if target.kind === "item"}
                  <span class="num"><strong>{perHour(z.perAction)}</strong><small>/h</small></span>
                {/if}
              </button>
            </li>
          {/each}
        </ol>
        {#if item}
          <h3 class="drops-head">
            Price history
            <span class="toggle small" role="radiogroup" aria-label="Price history range">
              {#each RANGES as r (r.range)}
                <button role="radio" aria-checked={historyRange === r.range} class:on={historyRange === r.range} onclick={() => (historyRange = r.range)}>{r.label}</button>
              {/each}
            </span>
          </h3>
          {#if historyError}
            <p class="empty">Could not load price history: {historyError}</p>
          {:else if !history}
            <p class="empty">Loading price history…</p>
          {:else if history.points.length < 2}
            <p class="empty">No price history for this item at this auction house yet.</p>
          {:else}
            <PriceChart {history} />
          {/if}
        {/if}
        {#if mob}
          <h3 class="drops-head">
            Drops at {actionsPerHour} kills/hour <span>Per kill <Money copper={value(mob)} /></span>
          </h3>
          <LootTable items={mobDrops} icons={book.icons} onselect={(id) => ontarget({ kind: "item", id })} />
        {/if}
      {/snippet}
      {#snippet map()}
        <ZoneMap zone={detail.zone.id} sources={shares} {ranks} bind:highlight />
        {#if !mob}
          <h3>{detail.zone.name} · sources</h3>
          <ul class="sources">
            {#each detail.sources as s (sourceKey(s.source))}
              {@const key = sourceKey(s.source)}
              <li class:lit={highlight === key} onmouseenter={() => (highlight = key)} onmouseleave={() => (highlight = undefined)}>
                <span class="swatch" class:node={s.source.kind !== "mob"}><Pin source={s.source} rank={ranks.get(key)} /></span>
                <a href={wowheadUrl(s.source.kind === "mob" ? "npc" : "object", s.source.id)} target="_blank" rel="noreferrer">{s.source.name}</a>
                <span class="meta">{describeSource(s.source)}</span>
                <span class="meta">{s.spawns} spawns</span>
                <span class="odds">{formatOdds(s.perAction)}</span>
              </li>
            {/each}
          </ul>
        {/if}
      {/snippet}
    </Workspace>
  {/if}
</article>

<style>
  .target {
    background: var(--panel);
    border: 1px solid var(--line);
    border-radius: 14px;
    padding: 1.1rem 1.3rem 1.3rem;
  }
  .head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem 1.5rem;
    margin-bottom: 1rem;
  }
  .title {
    display: flex;
    align-items: center;
    gap: 0.8rem;
  }
  .mob-pin {
    display: block;
    width: 34px;
    height: 34px;
    margin: 3px;
  }
  .drops-head {
    display: flex;
    justify-content: space-between;
    align-items: center;
  }
  .drops-head span {
    display: flex;
    gap: 0.4rem;
    text-transform: none;
    letter-spacing: 0;
    color: var(--text);
    font-size: 0.85rem;
  }
  .title img {
    width: 40px;
    height: 40px;
    border-radius: 6px;
    border: 1px solid #000;
  }
  .label {
    color: var(--muted);
    font-size: 0.75rem;
    text-transform: uppercase;
    letter-spacing: 0.1em;
  }
  h2 {
    font-family: var(--display);
    font-size: 1.4rem;
  }
  .actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.75rem;
  }
  .toggle {
    display: flex;
    background: var(--bg);
    border-radius: 9px;
    padding: 3px;
  }
  .toggle button {
    padding: 0.3rem 0.8rem;
    border-radius: 7px;
    color: var(--muted);
    font-size: 0.85rem;
  }
  .toggle.small {
    padding: 2px;
  }
  .toggle.small button {
    padding: 0.15rem 0.55rem;
    font-size: 0.75rem;
  }
  .toggle button.on {
    background: var(--gold);
    color: #1a1406;
    font-weight: 600;
  }
  .mobs {
    display: flex;
    align-items: center;
    gap: 0.4rem;
    color: var(--muted);
    font-size: 0.85rem;
  }
  .mobs input {
    accent-color: var(--gold);
  }
  .back {
    display: block;
    margin-bottom: 0.6rem;
    color: var(--muted);
    font-size: 0.85rem;
  }
  .back:hover {
    color: var(--gold);
  }
  .zones {
    list-style: none;
    display: grid;
    gap: 0.3rem;
  }
  .zones button {
    width: 100%;
    display: grid;
    grid-template-columns: 1.6rem 1fr auto auto;
    align-items: center;
    gap: 0.7rem;
    padding: 0.45rem 0.6rem;
    border-radius: 9px;
    text-align: left;
    background: var(--bg);
    border: 1px solid transparent;
  }
  .zones button:hover {
    border-color: var(--line);
  }
  .zones button.selected {
    border-color: var(--gold);
    background: var(--panel-hi);
  }
  .rank {
    color: var(--muted);
    font-size: 0.85rem;
  }
  .zone {
    display: grid;
    min-width: 0;
  }
  .zone small {
    color: var(--muted);
    font-size: 0.75rem;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .num {
    display: grid;
    justify-items: end;
    line-height: 1.15;
    font-variant-numeric: tabular-nums;
  }
  .num small {
    color: var(--muted);
    font-size: 0.7rem;
  }
  .sources {
    list-style: none;
    display: grid;
    gap: 0.1rem;
  }
  .sources li {
    display: grid;
    grid-template-columns: auto 1fr auto auto 4.5rem;
    align-items: center;
    gap: 0.8rem;
    padding: 0.3rem 0.4rem;
    border-radius: 6px;
    font-size: 0.9rem;
  }
  .sources li:hover,
  .sources li.lit {
    background: var(--bg);
  }
  .sources a {
    color: var(--text);
  }
  .swatch {
    display: block;
    width: 13px;
    height: 13px;
    margin: 0 3px;
  }
  .swatch.node {
    width: 16px;
    height: 16px;
    margin: 0 1px;
  }
  .meta {
    color: var(--muted);
    font-size: 0.8rem;
  }
  .odds {
    text-align: right;
    font-variant-numeric: tabular-nums;
  }
  .empty {
    color: var(--muted);
  }
</style>
