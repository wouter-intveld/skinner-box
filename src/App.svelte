<script lang="ts">
  import Money from "./lib/Money.svelte";
  import Pin, { TOP_SOURCES } from "./lib/Pin.svelte";
  import Tooltip from "./lib/Tooltip.svelte";
  import ZoneMap from "./lib/ZoneMap.svelte";
  import { hideTip, moveTip, showTip } from "./lib/tooltip.svelte";
  import { fetchMarkets, fetchPrices, RULESETS, type Market, type PriceBook } from "./lib/prices";
  import { rankZones, type Settings, type ZoneResult } from "./lib/scoring";
  import { QUALITY_COLORS, sourceKey, type SourceKind, type World } from "./lib/world";

  const UNKNOWN_ICON = "https://wow.zamimg.com/images/wow/icons/medium/inv_misc_questionmark.jpg";
  const KINDS: { kind: SourceKind; label: string; verb: string }[] = [
    { kind: "mob", label: "Mobs", verb: "kills" },
    { kind: "herb", label: "Herbs", verb: "nodes" },
    { kind: "ore", label: "Ore", verb: "nodes" },
  ];

  const saved = JSON.parse(localStorage.getItem("settings") ?? "{}");
  let settings: Settings = $state({
    kind: "mob",
    minLevel: 50,
    maxLevel: 60,
    skill: 300,
    elites: false,
    actionsPerHour: 60,
    ...saved.settings,
  });
  let marketKey: string = $state(saved.marketKey ?? "eu-2-111");
  let selectedZone: number | undefined = $state();
  let highlight: string | undefined = $state();
  let showAllZones = $state(false);
  const ZONES_COLLAPSED = 10;

  let world: World | undefined = $state();
  let markets: Market[] = $state([]);
  let book: PriceBook | undefined = $state();
  let error: string | undefined = $state();
  let loading = $state(true);

  $effect(() => {
    localStorage.setItem("settings", JSON.stringify({ settings, marketKey }));
  });

  Promise.all([fetch("/data/world.json").then((r) => r.json()), fetchMarkets()])
    .then(([w, m]) => {
      world = w;
      markets = m;
    })
    .catch((e) => (error = String(e)));

  $effect(() => {
    const key = marketKey;
    loading = true;
    fetchPrices(key)
      .then((b) => {
        if (key === marketKey) book = b;
      })
      .catch((e) => (error = String(e)))
      .finally(() => (loading = false));
  });

  const ranked: ZoneResult[] = $derived(world && book ? rankZones(world, book.prices, settings) : []);
  const top = $derived(ranked[0]?.goldPerHour ?? 1);
  const detail = $derived(ranked.find((z) => z.zone.id === selectedZone) ?? ranked[0]);
  const ranks = $derived(new Map((detail?.sources ?? []).slice(0, TOP_SOURCES).map((s, i) => [sourceKey(s.source), i])));
  const verb = $derived(KINDS.find((k) => k.kind === settings.kind)!.verb);

  const label = (m: Market) =>
    `${m.region.toUpperCase()} ${RULESETS[m.grp]} · ${m.faction === "neutral" ? "Blackwater" : m.faction[0].toUpperCase() + m.faction.slice(1)}`;
  const age = (t: number) => `${Math.max(0, Math.round((Date.now() - t) / 60000))} min ago`;
  const rate = (n: number) => (n < 0.1 ? "<0.1" : n.toFixed(n < 10 ? 1 : 0));
  const wowhead = (type: string, id: number) => `https://www.wowhead.com/forever/${type}=${id}`;
</script>

<header>
  <div class="brand">
    <span class="logo">◆</span>
    <div>
      <h1>Skinner Box</h1>
      <p>Where to farm in WoW Forever, priced by the live auction house</p>
    </div>
  </div>
  <label class="market">
    <span>Auction house</span>
    <select bind:value={marketKey}>
      {#each markets as m (m.key)}
        <option value={m.key}>{label(m)}</option>
      {/each}
    </select>
    {#if book}<small>{loading ? "refreshing…" : `snapshot ${age(book.snapshot)}`}</small>{/if}
  </label>
</header>

<section class="controls">
  <div class="tabs" role="tablist">
    {#each KINDS as k (k.kind)}
      <button role="tab" aria-selected={settings.kind === k.kind} class:active={settings.kind === k.kind} onclick={() => (settings.kind = k.kind)}>
        {k.label}
      </button>
    {/each}
  </div>

  {#if settings.kind === "mob"}
    <label>Level <input type="number" min="1" max="63" bind:value={settings.minLevel} /> – <input type="number" min="1" max="63" bind:value={settings.maxLevel} /></label>
    <label class="check"><input type="checkbox" bind:checked={settings.elites} /> Elites</label>
  {:else}
    <label>{settings.kind === "herb" ? "Herbalism" : "Mining"} <input type="number" min="0" max="300" step="5" bind:value={settings.skill} /></label>
  {/if}
  <label class="rate">
    {settings.actionsPerHour} {verb}/hour
    <input type="range" min="5" max="200" step="5" bind:value={settings.actionsPerHour} />
  </label>
</section>

{#if error}
  <p class="error">{error}</p>
{:else if !world || !book}
  <p class="empty">Loading world data and prices…</p>
{:else if ranked.length === 0}
  <p class="empty">Nothing to farm with these filters.</p>
{:else}
  <main>
    <section class="zone-strip">
      <ol class="zones">
        {#each showAllZones ? ranked : ranked.slice(0, ZONES_COLLAPSED) as z, i (z.zone.id)}
          <li>
            <button class:selected={detail?.zone.id === z.zone.id} onclick={() => (selectedZone = z.zone.id)}>
              <span class="rank">{i + 1}</span>
              <span class="name">{z.zone.name}</span>
              <span class="gph"><Money copper={z.goldPerHour} /><small>/h</small></span>
              <span class="bar" style:width="{(z.goldPerHour / top) * 100}%"></span>
            </button>
          </li>
        {/each}
      </ol>
      {#if ranked.length > ZONES_COLLAPSED}
        <button class="more" onclick={() => (showAllZones = !showAllZones)}>
          {showAllZones ? `Show top ${ZONES_COLLAPSED}` : `Show all ${ranked.length} zones`}
        </button>
      {/if}
    </section>

    {#if detail}
      <article class="detail">
        <div class="detail-head">
          <h2>{detail.zone.name}</h2>
          <div class="stats">
            <div><span>Per hour</span><strong><Money copper={detail.goldPerHour} /></strong></div>
            <div><span>Per {verb === "kills" ? "kill" : "node"}</span><strong><Money copper={detail.goldPerHour / settings.actionsPerHour} /></strong></div>
            {#if detail.coinPerHour > 0}<div><span>Of which coin</span><strong><Money copper={detail.coinPerHour} /></strong></div>{/if}
            <div><span>Spawns</span><strong>{detail.spawns}</strong></div>
          </div>
        </div>

        <div class="workspace">
          <div class="map-col">
            <ZoneMap zone={detail.zone.id} sources={detail.sources} {ranks} bind:highlight />
          </div>
          <div class="side">
            <div class="side-scroll">
              <h3>Best loot</h3>
              <table>
                <thead><tr><th>Item</th><th>Per h</th><th>AH/h</th><th>Value/h</th></tr></thead>
                <tbody>
                  {#each detail.items.slice(0, 12) as it (it.id)}
                    <tr>
                      <td>
                        <a
                          href={wowhead("item", it.id)}
                          target="_blank"
                          rel="noreferrer"
                          class="item"
                          style:color={QUALITY_COLORS[it.item.quality]}
                          onmouseenter={(e) => showTip({ kind: "item", id: it.id }, e)}
                          onmousemove={moveTip}
                          onmouseleave={hideTip}
                        >
                          <img src={book.icons.get(it.id) ?? UNKNOWN_ICON} alt="" />
                          {it.item.name}
                        </a>
                      </td>
                      <td class="num">{rate(it.perHour)}</td>
                      <td class="num" class:muted={it.sold < it.perHour}>{it.sold > 0 ? rate(it.sold) : "vendor"}</td>
                      <td class="num"><Money copper={it.goldPerHour} /></td>
                    </tr>
                  {/each}
                </tbody>
              </table>

              <h3>{settings.kind === "mob" ? "Mobs" : "Nodes"} here</h3>
              <ul class="sources">
                {#each detail.sources.slice(0, 15) as s (s.source.id)}
                  {@const key = sourceKey(s.source)}
                  <li class:lit={highlight === key} onmouseenter={() => (highlight = key)} onmouseleave={() => (highlight = undefined)}>
                    <span class="swatch" class:node={s.source.kind !== "mob"}><Pin source={s.source} rank={ranks.get(key)} /></span>
                    <span class="source-name">
                      <a href={wowhead(s.source.kind === "mob" ? "npc" : "object", s.source.id)} target="_blank" rel="noreferrer">{s.source.name}</a>
                      <span class="meta">
                        {#if s.source.kind === "mob"}lvl {s.source.level[0]}{s.source.level[1] !== s.source.level[0] ? `–${s.source.level[1]}` : ""}{s.source.elite ? " elite" : ""}{:else}skill {s.source.level[0]}{/if}
                        · {s.spawns} spawns
                      </span>
                    </span>
                    <Money copper={s.perAction} />
                  </li>
                {/each}
              </ul>
            </div>
          </div>
        </div>
      </article>
    {/if}
  </main>
  <Tooltip {world} {book} />
{/if}

<footer>
  Prices: <a href="https://auctionhouse.tk.gg/data/" target="_blank" rel="noreferrer">auctionhouse.tk.gg</a> · Loot: cmangos classic-db · Spawns: pfQuest · AH cut 5% applied, sales capped at 24h volume
</footer>

<style>
  header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 2rem;
    flex-wrap: wrap;
    padding: 1.5rem 2rem 1rem;
  }
  .brand {
    display: flex;
    gap: 0.9rem;
    align-items: center;
  }
  .logo {
    font-size: 1.9rem;
    color: var(--gold);
    text-shadow: 0 0 18px rgb(232 185 35 / 0.6);
  }
  h1 {
    font-family: var(--display);
    font-size: 1.6rem;
    letter-spacing: 0.04em;
    color: var(--gold);
  }
  .brand p {
    color: var(--muted);
    font-size: 0.85rem;
  }
  .market {
    display: grid;
    gap: 0.25rem;
    font-size: 0.75rem;
    color: var(--muted);
    text-transform: uppercase;
    letter-spacing: 0.08em;
  }
  .market small {
    text-transform: none;
    letter-spacing: 0;
  }

  .controls {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 1.25rem;
    margin: 0 2rem;
    padding: 0.8rem 1rem;
    background: var(--panel);
    border: 1px solid var(--line);
    border-radius: 12px;
  }
  .controls label {
    display: flex;
    align-items: center;
    gap: 0.45rem;
    color: var(--muted);
    font-size: 0.9rem;
  }
  .controls input[type="number"] {
    width: 4.2rem;
  }
  .rate {
    margin-left: auto;
    min-width: 15rem;
  }
  .rate input {
    flex: 1;
    accent-color: var(--gold);
  }
  .check input {
    accent-color: var(--gold);
  }
  .tabs {
    display: flex;
    background: var(--bg);
    border-radius: 9px;
    padding: 3px;
  }
  .tabs button {
    padding: 0.4rem 1rem;
    border-radius: 7px;
    color: var(--muted);
  }
  .tabs button.active {
    background: var(--gold);
    color: #1a1406;
    font-weight: 600;
  }

  main {
    display: grid;
    gap: 1rem;
    padding: 1rem 2rem;
  }
  .zone-strip {
    display: grid;
    gap: 0.5rem;
  }
  .zones {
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
  .zones button {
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
    transition: border-color 0.15s, background 0.15s;
  }
  .zones button:hover {
    border-color: var(--line);
  }
  .zones button.selected {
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

  .detail {
    background: var(--panel);
    border: 1px solid var(--line);
    border-radius: 14px;
    padding: 1.1rem 1.3rem 1.3rem;
  }
  .detail-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem 1.5rem;
    margin-bottom: 1rem;
  }
  .workspace {
    display: grid;
    grid-template-columns: minmax(0, 1.55fr) minmax(20rem, 1fr);
    gap: 1.25rem;
  }
  .side {
    position: relative;
  }
  .side-scroll {
    position: absolute;
    inset: 0;
    overflow-y: auto;
    padding-right: 0.4rem;
  }
  .side-scroll h3:first-child {
    margin-top: 0;
  }
  h2 {
    font-family: var(--display);
    font-size: 1.5rem;
    color: var(--gold);
  }
  h3 {
    margin: 1.5rem 0 0.6rem;
    font-size: 0.75rem;
    text-transform: uppercase;
    letter-spacing: 0.1em;
    color: var(--muted);
  }
  .stats {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
  }
  .stats div {
    display: grid;
    gap: 0.1rem;
    padding: 0.45rem 0.85rem;
    background: var(--bg);
    border-radius: 9px;
    min-width: 7.5rem;
  }
  .stats span {
    color: var(--muted);
    font-size: 0.75rem;
  }
  .stats strong {
    font-size: 1.15rem;
  }
  table {
    width: 100%;
    border-collapse: collapse;
  }
  th {
    white-space: nowrap;
    text-align: left;
    color: var(--muted);
    font-weight: 500;
    font-size: 0.8rem;
    padding: 0.3rem 0.5rem;
  }
  td {
    padding: 0.3rem 0.4rem;
    border-top: 1px solid var(--line);
    font-size: 0.9rem;
  }
  .num,
  th:not(:first-child) {
    text-align: right;
  }
  .muted {
    color: var(--muted);
  }
  .item {
    display: inline-flex;
    align-items: center;
    gap: 0.55rem;
  }
  .item img {
    width: 20px;
    height: 20px;
    border-radius: 4px;
    border: 1px solid #000;
  }
  .sources {
    list-style: none;
    display: grid;
    gap: 0.15rem;
  }
  .sources li {
    display: grid;
    grid-template-columns: auto 1fr auto;
    align-items: center;
    gap: 0.7rem;
    padding: 0.3rem 0.4rem;
    border-radius: 6px;
  }
  .source-name {
    display: grid;
    line-height: 1.25;
  }
  .sources li:hover,
  .sources li.lit {
    background: var(--bg);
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
  .sources a {
    color: var(--text);
  }
  .meta {
    color: var(--muted);
    font-size: 0.78rem;
  }

  @media (max-width: 1200px) {
    .zones {
      grid-template-columns: repeat(3, minmax(0, 1fr));
    }
  }
  @media (max-width: 1000px) {
    .workspace {
      grid-template-columns: minmax(0, 1fr);
    }
    .side-scroll {
      position: static;
      overflow: visible;
      padding-right: 0;
    }
  }
  .empty,
  .error {
    padding: 3rem 2rem;
    color: var(--muted);
  }
  .error {
    color: #ff6b6b;
  }
  footer {
    padding: 1rem 2rem 2rem;
    color: var(--muted);
    font-size: 0.8rem;
  }

  @media (max-width: 860px) {
    header,
    main,
    footer {
      padding-inline: 1rem;
    }
    .controls {
      margin: 0 1rem;
    }
    .detail {
      padding: 1rem;
      overflow-x: auto;
    }
    .zones {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
    .rate {
      margin-left: 0;
    }
  }
</style>
