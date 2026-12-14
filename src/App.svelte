<script lang="ts">
  import { tick } from "svelte";
  import FarmActions from "./lib/FarmActions.svelte";
  import FavoritesMenu from "./lib/FavoritesMenu.svelte";
  import LootTable from "./lib/LootTable.svelte";
  import Money from "./lib/Money.svelte";
  import { TOP_SOURCES } from "./lib/Pin.svelte";
  import SourceList from "./lib/SourceList.svelte";
  import TargetSearch from "./lib/TargetSearch.svelte";
  import TargetView from "./lib/TargetView.svelte";
  import Tooltip from "./lib/Tooltip.svelte";
  import Workspace from "./lib/Workspace.svelte";
  import ZoneGrid from "./lib/ZoneGrid.svelte";
  import ZoneMap from "./lib/ZoneMap.svelte";
  import { errorText } from "./lib/errors";
  import { FavoriteList, browserFavorites, setFavorites } from "./lib/favorites.svelte";
  import { encodeFarmQuery, type FarmFilter, type FarmNotice } from "./lib/farmView";
  import { market } from "./lib/market.svelte";
  import { Navigation, browserHistory, editFilter, fitsSaved, targetView, withKind } from "./lib/navigation.svelte";
  import { DEFAULT_MARKET, LIMITS } from "./lib/prefs";
  import { validMarketKey } from "./lib/prices";
  import { itemYields, priceZones, sourceShares, sourceValuer, zoneYields, type ZoneResult } from "./lib/scoring";
  import { SESSION_PRESETS, forSession, formatCount, parseMinutes } from "./lib/session";
  import { prefs, savePrefs } from "./lib/settings.svelte";
  import type { Target, TargetSort } from "./lib/target";
  import { sourceKey, type SourceKind, type World } from "./lib/world";

  const KINDS: { kind: SourceKind; label: string; verb: string }[] = [
    { kind: "mob", label: "Mobs", verb: "kills" },
    { kind: "herb", label: "Herbs", verb: "nodes" },
    { kind: "ore", label: "Ore", verb: "nodes" },
  ];
  const SHOWN_ITEMS = 12;
  const NOTICES: Record<FarmNotice, string> = {
    "invalid-link": "This link does not describe a farm Skinner Box knows, so the default rankings are shown.",
    "invalid-filter": "Some filters in this link were not valid and use their defaults instead.",
    "invalid-zone": "The zone in this link was not valid, so the best zone is shown.",
    "unavailable-zone": "The chosen zone is not among these results, so the best zone is shown.",
  };

  const settings = prefs.settings;
  let highlight: string | undefined = $state();

  // Links and history decide what this tab shows; only deliberate edits below also change saved preferences.
  const nav = new Navigation(browserHistory(), () => prefs);
  $effect(() => nav.listen());
  // Saved farms are a separate list in this browser, so opening one changes the view and never the preferences.
  const favorites = setFavorites(new FavoriteList(browserFavorites()));
  $effect(() => favorites.listen());
  const view = $derived(nav.view);
  const filter = $derived(view?.view === "ranked" ? view.filter : undefined);

  // Loaded once and never mutated, so it needs no deep proxies.
  let world: World | undefined = $state.raw();
  let loadError: string | undefined = $state();

  $effect(savePrefs);

  async function loadWorld(): Promise<World> {
    const res = await fetch("/data/world.json");
    if (!res.ok) throw new Error(`world data: HTTP ${res.status} (run \`bun run data\`)`);
    return res.json();
  }

  loadWorld().then(
    (w) => {
      world = w;
      nav.setWorld(w);
    },
    (e) => (loadError = errorText(e)),
  );

  // A saved key can outlive its house; without any listed house the saved key stays for when they return.
  async function loadMarkets() {
    const markets = await market.loadMarkets();
    const key = markets && validMarketKey(prefs.marketKey, markets, DEFAULT_MARKET);
    if (key) prefs.marketKey = key;
  }
  loadMarkets();

  $effect(() => {
    market.load(prefs.marketKey);
  });
  const listError = $derived(market.list.status === "failed" ? market.list.message : undefined);
  const noHouses = $derived(market.markets?.length === 0);
  const loaded = $derived(market.loaded);
  // Loaded prices stay hidden while tk.gg lists no houses, so nothing may claim they are shown then.
  const book = $derived(noHouses ? undefined : loaded?.book);

  const yields = $derived(world && filter ? zoneYields(world, filter) : []);
  const ranked: ZoneResult[] = $derived(
    world && book ? priceZones(yields, world, book.prices, settings.actionsPerHour) : [],
  );
  // The breakdowns below hang off the zone id and yield, not the ranked row, so a new
  // farming rate re-ranks zones without revaluing the selected zone's sources.
  const detailId = $derived((ranked.find((z) => z.zone.id === view?.zone) ?? ranked[0])?.zone.id);
  $effect(() => {
    if (filter && book) nav.checkZones(ranked.map((z) => z.zone.id));
  });
  const detail = $derived(ranked.find((z) => z.zone.id === detailId));
  const detailYield = $derived(yields.find((y) => y.zone.id === detailId));
  const value = $derived(world && book ? sourceValuer(world, book.prices) : undefined);
  const detailSources = $derived(detailYield && value ? sourceShares(detailYield.sources, value) : []);
  const detailItems = $derived(
    detailYield && world && book
      ? itemYields(detailYield.unitsPerAction, world, book.prices, settings.actionsPerHour).slice(0, SHOWN_ITEMS)
      : [],
  );
  const ranks = $derived(new Map(detailSources.slice(0, TOP_SOURCES).map((s, i) => [sourceKey(s.source), i])));
  const verb = $derived(KINDS.find((k) => k.kind === (filter?.kind ?? settings.kind))!.verb);

  const targetHref = (target: Target) => encodeFarmQuery(targetView(target, prefs, view));

  function chooseTarget(target: Target) {
    const next = targetView(target, prefs, view);
    if (next === view) return;
    prefs.target = target;
    nav.go(next);
  }

  function backToZones() {
    prefs.target = null;
    nav.go(nav.back);
  }

  function switchKind(kind: SourceKind) {
    if (view?.view !== "ranked") return;
    const next = withKind(view, kind, prefs);
    if (next === view) return;
    settings.kind = kind;
    nav.go(next);
  }

  function edit(change: Partial<FarmFilter>) {
    if (view?.view !== "ranked") return;
    const next = editFilter(view.filter, change);
    if (!next) return;
    if (fitsSaved(prefs, change)) Object.assign(settings, change);
    nav.edit({ ...view, filter: next });
  }

  function setSort(sort: TargetSort) {
    if (view?.view !== "item") return;
    prefs.targetSort = sort;
    nav.edit({ ...view, sort });
  }

  function setMobs(mobs: boolean) {
    if (view?.view !== "item") return;
    prefs.targetMobs = mobs;
    nav.edit({ ...view, mobs });
  }

  // A number field shows what is applied once the user leaves it, dropping input the filters rejected.
  function settle(input: HTMLInputElement, value: number) {
    input.value = String(value);
  }

  const minutes = $derived(prefs.sessionMinutes);
  let customSession = $state(!SESSION_PRESETS.includes(prefs.sessionMinutes));
  let sessionError: string | undefined = $state();
  let customInput: HTMLInputElement | undefined = $state();

  function chooseSession(m: number) {
    prefs.sessionMinutes = m;
    customSession = false;
    sessionError = undefined;
  }

  async function openCustom() {
    customSession = true;
    await tick();
    customInput?.select();
  }

  // Typed minutes apply on Enter or blur; rejected input keeps the last valid length until fixed or Escape.
  function commitSession(input: HTMLInputElement) {
    const m = parseMinutes(input.value);
    if (m === undefined) {
      sessionError = `Enter whole minutes from ${LIMITS.sessionMinutes.min} to ${LIMITS.sessionMinutes.max}`;
      return;
    }
    sessionError = undefined;
    prefs.sessionMinutes = m;
    input.value = String(m);
  }

  function sessionKey(e: KeyboardEvent & { currentTarget: HTMLInputElement }) {
    if (e.key === "Enter") commitSession(e.currentTarget);
    else if (e.key === "Escape") {
      e.currentTarget.value = String(prefs.sessionMinutes);
      sessionError = undefined;
    }
  }

  const age = (t: number) => `${Math.max(0, Math.round((Date.now() - t) / 60000))} min ago`;
</script>

<header>
  <div class="brand">
    <img class="logo" src="/favicon.svg" alt="" width="40" height="40" />
    <div>
      <h1>Skinner Box</h1>
      <p>Where to farm in WoW Forever, priced by the live auction house</p>
    </div>
  </div>
  {#if world}
    <div class="find">
      {#if book}<TargetSearch {world} icons={book.icons} onselect={chooseTarget} />{/if}
      <FavoritesMenu {favorites} {world} ongo={(next) => nav.go(next)} />
    </div>
  {/if}
  <label class="market">
    <span>Auction house</span>
    <select bind:value={prefs.marketKey} disabled={market.groups.length === 0}>
      {#each market.groups as group (group.label)}
        <optgroup label={group.label}>
          {#each group.options as option (option.key)}
            <option value={option.key}>{option.label}</option>
          {/each}
        </optgroup>
      {/each}
    </select>
    {#if book}<small>snapshot {age(book.snapshot)}{market.pending ? " · loading…" : ""}</small>{/if}
  </label>
</header>

<section class="controls">
  {#if filter}
  <div class="tabs" role="tablist">
    {#each KINDS as k (k.kind)}
      <button role="tab" aria-selected={filter.kind === k.kind} class:active={filter.kind === k.kind} onclick={() => switchKind(k.kind)}>
        {k.label}
      </button>
    {/each}
  </div>

  {#if filter.kind === "mob"}
    <label>Level
      <input type="number" min={LIMITS.level.min} max={LIMITS.level.max} value={filter.minLevel} aria-label="Minimum level" oninput={(e) => edit({ minLevel: e.currentTarget.valueAsNumber })} onchange={(e) => settle(e.currentTarget, filter.minLevel)} />
      –
      <input type="number" min={LIMITS.level.min} max={LIMITS.level.max} value={filter.maxLevel} aria-label="Maximum level" oninput={(e) => edit({ maxLevel: e.currentTarget.valueAsNumber })} onchange={(e) => settle(e.currentTarget, filter.maxLevel)} />
    </label>
    <label class="check"><input type="checkbox" checked={filter.elites} onchange={(e) => edit({ elites: e.currentTarget.checked })} /> Elites</label>
  {:else}
    <label>{filter.kind === "herb" ? "Herbalism" : "Mining"}
      <input type="number" min={LIMITS.skill.min} max={LIMITS.skill.max} step={LIMITS.skill.step} value={filter.skill} oninput={(e) => edit({ skill: e.currentTarget.valueAsNumber })} onchange={(e) => settle(e.currentTarget, filter.skill)} />
    </label>
  {/if}
  {/if}
  <label class="rate">
    {settings.actionsPerHour} {view && view.view !== "ranked" ? "kills or nodes" : verb}/hour
    <input type="range" min={LIMITS.actionsPerHour.min} max={LIMITS.actionsPerHour.max} step={LIMITS.actionsPerHour.step} bind:value={settings.actionsPerHour} />
  </label>
  <div class="session">
    <span id="session-label">Session</span>
    <div class="tabs" role="radiogroup" aria-labelledby="session-label">
      {#each SESSION_PRESETS as m (m)}
        {@const on = !customSession && minutes === m}
        <button role="radio" aria-checked={on} class:active={on} onclick={() => chooseSession(m)}>{m} min</button>
      {/each}
      <button role="radio" aria-checked={customSession} class:active={customSession} onclick={openCustom}>Custom</button>
    </div>
    {#if customSession}
      <label>
        <input
          bind:this={customInput}
          type="number"
          min={LIMITS.sessionMinutes.min}
          max={LIMITS.sessionMinutes.max}
          step={LIMITS.sessionMinutes.step}
          value={minutes}
          aria-label="Custom session length in minutes"
          aria-invalid={sessionError ? "true" : undefined}
          aria-describedby={sessionError ? "session-error" : undefined}
          onkeydown={sessionKey}
          onblur={(e) => commitSession(e.currentTarget)}
        />
        min
      </label>
    {/if}
    {#if sessionError}<small id="session-error" class="invalid" role="alert">{sessionError}</small>{/if}
  </div>
</section>

{#snippet retryList()}
  <button class="retry" disabled={market.retrying} onclick={loadMarkets}>{market.retrying ? "Retrying…" : "Retry"}</button>
{/snippet}
{#snippet retryPrices()}
  <button class="retry" onclick={() => market.load(prefs.marketKey, { retry: true })}>Retry</button>
{/snippet}

<!-- Banners describe prices on screen, so they only show alongside rankings or the target view. -->
{#if world && book && loaded && !loadError}
  {#if listError}
    <p class="banner">
      Could not load the auction house list: {listError}. Showing {market.label(loaded.key)} prices.
      {@render retryList()}
    </p>
  {:else if market.error}
    <p class="banner">
      Could not load prices for {market.label(market.error.key)}: {market.error.message}.
      {loaded.key === market.error.key ? "Showing the last prices that loaded." : `Showing ${market.label(loaded.key)} prices instead.`}
      {@render retryPrices()}
    </p>
  {:else if market.pending && loaded.key !== market.pending}
    <p class="banner info">Loading {market.label(market.pending)} prices. Showing {market.label(loaded.key)} prices until they arrive.</p>
  {/if}
{/if}

{#if world && view}
  <div class="notices" role="status">
    {#each nav.notices as notice (notice)}<p class="banner info">{NOTICES[notice]}</p>{/each}
  </div>
{/if}

{#if loadError}
  <p class="error">{loadError}</p>
{:else if !world || !view}
  <p class="empty">Loading world data…</p>
{:else if noHouses}
  <p class="empty">
    tk.gg lists no WoW Forever auction houses with prices right now, so there is nothing to rank.
    {@render retryList()}
  </p>
{:else if !book && listError}
  <p class="empty">Could not load the auction house list: {listError}. {@render retryList()}</p>
{:else if !book && market.error}
  <p class="empty">
    Could not load prices for {market.label(market.error.key)}: {market.error.message}. {@render retryPrices()}
  </p>
{:else if !book}
  <p class="empty">Loading prices…</p>
{:else if view.view !== "ranked"}
  <main>
    <TargetView
      {world}
      {book}
      houses={loaded?.houses ?? []}
      {view}
      back={nav.back}
      actionsPerHour={settings.actionsPerHour}
      sessionMinutes={minutes}
      {targetHref}
      ongo={(next) => nav.go(next)}
      onback={backToZones}
      ontarget={chooseTarget}
      onsort={setSort}
      onmobs={setMobs}
      onzones={(zones) => nav.checkZones(zones)}
    />
  </main>
  <Tooltip {world} {book} />
{:else if ranked.length === 0}
  <p class="empty">Nothing to farm with these filters.</p>
{:else}
  {@const icons = book.icons}
  <main>
    <ZoneGrid
      zones={ranked}
      selected={detail?.zone.id}
      href={(zone) => encodeFarmQuery({ ...view, zone })}
      onselect={(zone) => nav.go({ ...view, zone })}
    />

    {#if detail}
      <article class="detail">
        <div class="detail-head">
          <div class="title">
            <h2>{detail.zone.name}</h2>
            <FarmActions {view} ongo={(next) => nav.go(next)} />
          </div>
          <div class="figures">
            <div class="stats">
              <div><span>Per hour</span><strong><Money copper={detail.goldPerHour} /></strong></div>
              <div><span>Per {verb === "kills" ? "kill" : "node"}</span><strong><Money copper={detail.goldPerHour / settings.actionsPerHour} /></strong></div>
              {#if detail.coinPerHour > 0}<div><span>Of which coin</span><strong><Money copper={detail.coinPerHour} /></strong></div>{/if}
              <div><span>Spawns</span><strong>{detail.spawns}</strong></div>
            </div>
            <div class="stats expected">
              <span class="period">Expected in {minutes} min</span>
              <div><span>Earnings</span><strong><Money copper={forSession(detail.goldPerHour, minutes)} /></strong></div>
              {#if detail.coinPerHour > 0}<div><span>Of which coin</span><strong><Money copper={forSession(detail.coinPerHour, minutes)} /></strong></div>{/if}
              <div><span>{verb === "kills" ? "Kills" : "Nodes"}</span><strong>{formatCount(forSession(settings.actionsPerHour, minutes))}</strong></div>
            </div>
          </div>
        </div>

        <Workspace>
          {#snippet map()}
            <ZoneMap zone={detail.zone.id} sources={detailSources} {ranks} bind:highlight />
          {/snippet}
          {#snippet side()}
            <h3>Best loot</h3>
            <LootTable
              items={detailItems}
              {icons}
              {minutes}
              target={{ href: (id) => targetHref({ kind: "item", id }), onselect: (id) => chooseTarget({ kind: "item", id }) }}
            />
            <h3>{view.filter.kind === "mob" ? "Mobs" : "Nodes"} here</h3>
            <SourceList
              sources={detailSources}
              {ranks}
              bind:highlight
              target={{ href: (id) => targetHref({ kind: "mob", id }), onselect: (id) => chooseTarget({ kind: "mob", id }) }}
            />
          {/snippet}
        </Workspace>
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
    flex-shrink: 0;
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
  .find {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem;
    min-width: 0;
    max-width: 34rem;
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
  .session {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.45rem;
    color: var(--muted);
    font-size: 0.9rem;
  }
  .session .tabs button {
    padding: 0.3rem 0.7rem;
  }
  .tabs button:focus-visible {
    outline: 2px solid var(--gold);
    outline-offset: 2px;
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
  .title {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem 1rem;
  }
  .notices {
    display: grid;
  }
  h2 {
    font-family: var(--display);
    font-size: 1.5rem;
    color: var(--gold);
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
  .figures {
    display: grid;
    gap: 0.5rem;
  }
  .expected div {
    background: none;
    border: 1px solid var(--line);
  }
  .stats .period {
    align-self: center;
    min-width: 7.5rem;
    text-transform: uppercase;
    letter-spacing: 0.1em;
  }

  .empty,
  .error {
    padding: 3rem 2rem;
    color: var(--muted);
  }
  .error,
  .invalid {
    color: #ff6b6b;
  }
  .banner {
    margin: 1rem 2rem 0;
    padding: 0.6rem 1rem;
    border: 1px solid rgb(255 107 107 / 0.4);
    border-radius: 9px;
    background: rgb(255 107 107 / 0.08);
    color: #ffb4b4;
    font-size: 0.9rem;
  }
  .banner.info {
    border-color: var(--line);
    background: var(--panel);
    color: var(--muted);
  }
  .retry {
    margin-left: 0.4rem;
    color: var(--gold);
    text-decoration: underline;
  }
  .retry:disabled {
    color: var(--muted);
    text-decoration: none;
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
    .rate {
      margin-left: 0;
    }
    .stats .period {
      flex-basis: 100%;
    }
  }
</style>
