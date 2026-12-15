<script lang="ts">
  import { tick } from "svelte";
  import FarmActions from "./lib/FarmActions.svelte";
  import FavoritesMenu from "./lib/FavoritesMenu.svelte";
  import IncomeBreakdown from "./lib/IncomeBreakdown.svelte";
  import LootTable from "./lib/LootTable.svelte";
  import Money from "./lib/Money.svelte";
  import { TOP_SOURCES } from "./lib/Pin.svelte";
  import SourceList from "./lib/SourceList.svelte";
  import TargetSearch from "./lib/TargetSearch.svelte";
  import TargetView from "./lib/TargetView.svelte";
  import Tooltip from "./lib/Tooltip.svelte";
  import Workspace from "./lib/Workspace.svelte";
  import ZoneComparison from "./lib/ZoneComparison.svelte";
  import ZoneGrid, { COLLAPSED } from "./lib/ZoneGrid.svelte";
  import {
    MAX_COMPARED,
    NO_COMPARISON,
    clearCompared,
    comparedIds,
    comparedRows,
    comparisonScope,
    reconcileCompared,
    settledRows,
    toggleCompared,
    type Comparison,
  } from "./lib/comparison";
  import ZoneMap from "./lib/ZoneMap.svelte";
  import { errorText } from "./lib/errors";
  import { FavoriteList, browserFavorites, setFavorites } from "./lib/favorites.svelte";
  import { encodeFarmQuery, rankMode, withRank, type FarmFilter, type FarmNotice } from "./lib/farmView";
  import { market } from "./lib/market.svelte";
  import { Navigation, browserHistory, editFilter, targetView, withKind, zoneView } from "./lib/navigation.svelte";
  import { KIND_TEXT, formatPercent } from "./lib/format";
  import { DEFAULT_MARKET, KINDS, LIMITS, skillLimit } from "./lib/prefs";
  import { validMarketKey } from "./lib/prices";
  import {
    itemYields,
    priceZones,
    rankByIncome,
    sourceShares,
    sourceValuer,
    zoneYields,
    type IncomeMode,
    type ZoneResult,
  } from "./lib/scoring";
  import { createMinutesField } from "./lib/minutesField.svelte";
  import { SESSION_PRESETS, forSession, formatCount } from "./lib/session";
  import { createSettings } from "./lib/settings.svelte";
  import { includesMobs, itemSources, type Target, type TargetSort } from "./lib/target";
  import { sourceKey, type SourceKind, type World } from "./lib/world";

  const RANKINGS: { mode: IncomeMode; label: string }[] = [
    { mode: "expected", label: "Expected" },
    { mode: "frequent", label: "Frequent items + coin" },
  ];
  const SHOWN_ITEMS = 12;
  const NOTICES: Record<FarmNotice, string> = {
    "invalid-link": "This link does not describe a farm Skinner Box knows, so the default rankings are shown.",
    "invalid-filter": "Some filters in this link were not valid and use their defaults instead.",
    "invalid-zone": "The zone in this link was not valid, so the best zone is shown.",
    "unavailable-zone": "The chosen zone is not among these results, so the best zone is shown.",
  };

  const { live, saved, set, setRate, replaceMarketKey, saveFilterEdit, saveKind, saveTarget } = createSettings();
  let highlight: string | undefined = $state();

  // Links and history decide what this tab shows; only deliberate edits below also change saved preferences.
  const nav = new Navigation(browserHistory(), saved);
  $effect(() => nav.listen());
  // Saved farms are a separate list in this browser, so opening one changes the view and never the preferences.
  const favorites = setFavorites(new FavoriteList(browserFavorites()));
  $effect(() => favorites.listen());
  const view = $derived(nav.view);
  const filter = $derived(view?.view === "ranked" ? view.filter : undefined);

  // Loaded once and never mutated, so it needs no deep proxies.
  let world: World | undefined = $state.raw();
  let loadError: string | undefined = $state();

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

  // A saved key can outlive its house; without any selectable house the saved key stays for when they return.
  async function loadMarkets() {
    const markets = await market.loadMarkets();
    const key = markets && validMarketKey(live.marketKey, markets, DEFAULT_MARKET);
    if (key && key !== live.marketKey) replaceMarketKey(live.marketKey, key);
  }
  loadMarkets();

  $effect(() => market.listen());
  $effect(() => {
    market.load(live.marketKey);
  });
  const listError = $derived(market.list.status === "failed" ? market.list.message : undefined);
  const noHouses = $derived(market.noMarkets);
  const loaded = $derived(market.loaded);
  // Loaded prices stay hidden while tk.gg lists no houses, so nothing may claim they are shown then.
  const book = $derived(noHouses ? undefined : loaded?.book);

  const value = $derived(world && book ? sourceValuer(world, book.prices) : undefined);
  const yields = $derived(world && filter ? zoneYields(world, filter) : []);
  const rate = $derived(filter ? live.rates[filter.kind] : 0);
  const expectedRows: ZoneResult[] = $derived(world && book ? priceZones(yields, world, book.prices, rate) : []);
  // The ranking only reorders the priced rows, so switching it loads and prices nothing.
  const mode = $derived(view?.view === "ranked" ? rankMode(view) : "expected");
  const ranked = $derived(rankByIncome(expectedRows, mode));
  const detail = $derived(ranked.find((z) => z.zone.id === view?.zone) ?? ranked[0]);
  const detailId = $derived(detail?.zone.id);
  $effect(() => {
    if (filter && book) nav.checkZones(ranked.map((z) => z.zone.id));
  });
  const detailYield = $derived(detail?.yield);
  const detailSources = $derived(detailYield && value ? sourceShares(detailYield.sources, value) : []);
  // Open water has few places to pin, so its map adds the zone's pools you can fish: their spots mark fishable water.
  const poolShares = $derived.by(() => {
    if (!world || !value || filter?.kind !== "fish") return [];
    const pools = zoneYields(world, { ...filter, kind: "pool" }).find((y) => y.zone.id === detailId);
    return pools ? sourceShares(pools.sources, value) : [];
  });
  const mapSources = $derived([...detailSources, ...poolShares]);
  const detailItems = $derived(
    detail && world && book
      ? itemYields(detail.yield.unitsPerAction, world, book.prices, detail.actionsPerHour).slice(0, SHOWN_ITEMS)
      : [],
  );
  const ranks = $derived(new Map(detailSources.slice(0, TOP_SOURCES).map((s, i) => [sourceKey(s.source), i])));
  const text = $derived(filter && KIND_TEXT[filter.kind]);
  // An item's sources depend only on its id, so sorting, pinning a zone or toggling mobs reuses them.
  const itemId = $derived(view?.view === "item" ? view.id : undefined);
  const found = $derived(world && itemId !== undefined ? itemSources(world, itemId) : []);
  // One rate per kind the view farms: an item view shows each kind of source that yields the item.
  const rateKinds: SourceKind[] = $derived.by(() => {
    if (!view || view.view === "ranked") return filter ? [filter.kind] : [];
    if (view.view === "mob" || !world) return ["mob"];
    const mobs = includesMobs(found, view.mobs);
    return KINDS.filter((k) => (k !== "mob" || mobs) && found.some((s) => s.source.kind === k));
  });
  const capitalize = (s: string) => s[0].toUpperCase() + s.slice(1);

  // Zones picked for comparison live only in this tab's memory. They follow the current rows by id, so prices,
  // rate, ranking and duration change their amounts but never which zones are compared.
  let comparison: Comparison = $state.raw(NO_COMPARISON);
  // A removal notice describes the filters that caused it, so the next filter edit retires it.
  let removal: { filter: FarmFilter; text: string } | undefined = $state.raw();
  const comparisonNotice = $derived(removal && removal.filter === filter ? removal.text : undefined);
  const scope = $derived(comparisonScope(view));
  const compared = $derived(comparedIds(comparison, scope));
  const comparedZones = $derived(comparedRows(compared, ranked));
  // Picks the rows on screen lack while results are unsettled (prices loading, no houses); they stay picked until prices settle.
  const heldPicks = $derived(compared.length - comparedZones.length);
  let showAllZones = $state(false);
  // The grid comes back collapsed each time it reappears.
  $effect(() => {
    if (!ranked.length) showAllZones = false;
  });
  // Only a pick whose checkbox the grid lists can be unticked.
  const pickListed = $derived((showAllZones ? ranked : ranked.slice(0, COLLAPSED)).some((z) => compared.includes(z.zone.id)));
  const zoneNames = new Intl.ListFormat("en", { type: "conjunction" });

  $effect(() => {
    // Rows from no prices, or from the previous book while others load, are not settled, so they drop no zone.
    const rows = settledRows(ranked, { shown: !!(world && filter && book), loading: market.pending !== undefined });
    const { comparison: next, removed } = reconcileCompared(comparison, scope, rows);
    if (next === comparison) return;
    comparison = next;
    const names = removed.map((id) => world?.zones.find((z) => z.id === id)?.name ?? `Zone ${id}`);
    removal =
      filter && names.length
        ? {
            filter,
            text: `${zoneNames.format(names)} ${names.length === 1 ? "is" : "are"} not among these results, so the comparison no longer includes ${names.length === 1 ? "it" : "them"}.`,
          }
        : undefined;
  });

  function toggleCompare(zone: number) {
    comparison = toggleCompared(comparison, scope, zone);
    removal = undefined;
  }

  // Clear leaves with the selection: focus moves to the first box that can start a new one, or, in a view
  // without zones, to the message that says why.
  async function clearComparison() {
    comparison = clearCompared(comparison, scope);
    removal = undefined;
    await tick();
    (document.querySelector<HTMLElement>(".zone-grid .compare input") ?? document.getElementById("view-message"))?.focus();
  }

  // Focus takes the removed column's place, or moves to the grid once the table closes.
  async function removeCompared(zone: number) {
    const index = comparedZones.findIndex((z) => z.zone.id === zone);
    toggleCompare(zone);
    await tick();
    const left = comparedZones.map((z) => z.zone.id);
    const next =
      left.length > 1
        ? document.getElementById(`compare-remove-${left[Math.min(index, left.length - 1)]}`)
        : (document.getElementById(`compare-${left[0]}`) ?? document.getElementById("compare-clear"));
    next?.focus();
  }

  const targetHref = (target: Target) => encodeFarmQuery(targetView(target, live, view));

  function chooseTarget(target: Target) {
    const next = targetView(target, live, view);
    if (next === view) return;
    saveTarget(target);
    nav.go(next);
  }

  // A zone from the search leaves a target farm and opens the ranking with the zone pinned. Widened levels stay on screen only.
  function chooseZone(zone: number) {
    if (!world || !view) return;
    const from = view.view === "ranked" ? view : nav.back;
    const next = zoneView(from, zone, world, saved());
    if (!next) return;
    if (view.view !== "ranked") saveTarget(null);
    if (next.filter.kind !== from.filter.kind) saveKind(next.filter.kind);
    nav.go(next);
  }

  function backToZones() {
    nav.go(nav.backFrom(saveTarget(null)));
  }

  function switchKind(kind: SourceKind) {
    if (view?.view !== "ranked" || view.filter.kind === kind) return;
    nav.go(withKind(view, kind, saveKind(kind)));
  }

  function edit(change: Partial<FarmFilter>) {
    if (view?.view !== "ranked") return;
    const next = editFilter(view.filter, change);
    if (!next) return;
    saveFilterEdit(change);
    nav.edit({ ...view, filter: next });
  }

  // The ranking belongs to the view on screen, like its filters, but is never a saved preference.
  function setRank(next: IncomeMode) {
    if (view?.view !== "ranked") return;
    nav.edit(withRank(view, next));
  }

  function setSort(sort: TargetSort) {
    if (view?.view !== "item") return;
    set("targetSort", sort);
    nav.edit({ ...view, sort });
  }

  function setMobs(mobs: boolean) {
    if (view?.view !== "item") return;
    set("targetMobs", mobs);
    nav.edit({ ...view, mobs });
  }

  // A number field shows what is applied once the user leaves it, dropping input the filters rejected.
  function settle(input: HTMLInputElement, value: number) {
    input.value = String(value);
  }

  const minutes = $derived(live.sessionMinutes);
  let customSession = $state(!SESSION_PRESETS.includes(live.sessionMinutes));
  const sessionField = createMinutesField(() => live.sessionMinutes, (m) => set("sessionMinutes", m));
  const sessionError = $derived(sessionField.error);
  let customInput: HTMLInputElement | undefined = $state();

  function chooseSession(m: number) {
    set("sessionMinutes", m);
    customSession = false;
    sessionField.reset();
  }

  async function openCustom() {
    customSession = true;
    await tick();
    customInput?.select();
  }

  const age = (t: number) => `${Math.max(0, Math.round((market.now - t) / 60000))} min ago`;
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
      {#if book}<TargetSearch {world} icons={book.icons} onselect={chooseTarget} onzone={chooseZone} />{/if}
      <FavoritesMenu {favorites} {world} ongo={(next) => nav.go(next)} />
    </div>
  {/if}
  <label class="market">
    <span>Auction house</span>
    <select value={live.marketKey} onchange={(e) => set("marketKey", e.currentTarget.value)} disabled={market.groups.length === 0}>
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
    {#each KINDS as k (k)}
      <button role="tab" aria-selected={filter.kind === k} class:active={filter.kind === k} onclick={() => switchKind(k)}>
        {KIND_TEXT[k].label}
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
    {@const limit = skillLimit(filter.kind)}
    <label>{KIND_TEXT[filter.kind].skill}
      <input type="number" min={limit.min} max={limit.max} step={limit.step} value={filter.skill} oninput={(e) => edit({ skill: e.currentTarget.valueAsNumber })} onchange={(e) => settle(e.currentTarget, filter.skill)} />
    </label>
  {/if}
  <fieldset class="rank">
    <legend>Rank by</legend>
    <div class="tabs">
      {#each RANKINGS as r (r.mode)}
        <label class:active={mode === r.mode}>
          <input type="radio" name="rank" value={r.mode} checked={mode === r.mode} onchange={() => setRank(r.mode)} />
          {r.label}
        </label>
      {/each}
    </div>
  </fieldset>
  {/if}
  {#each rateKinds as k (k)}
    <label class="rate">
      {live.rates[k]} {KIND_TEXT[k].rate}/hour
      <input type="range" min={LIMITS.actionsPerHour.min} max={LIMITS.actionsPerHour.max} step={LIMITS.actionsPerHour.step} value={live.rates[k]} oninput={(e) => setRate(k, e.currentTarget.valueAsNumber)} />
    </label>
  {/each}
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
          oninput={(e) => sessionField.input(e.currentTarget)}
          onkeydown={sessionField.key}
          onblur={(e) => sessionField.blur(e.currentTarget)}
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
  <button class="retry" onclick={() => market.load(live.marketKey, { retry: true })}>Retry</button>
{/snippet}

<!-- Banners describe prices on screen, so they only show alongside rankings or the target view. -->
{#if world && book && loaded && !loadError}
  {#each market.notices as notice (notice)}
    {#if notice === "list"}
      <p class="banner">
        Could not load the auction house list: {listError}. Showing {market.label(loaded.key)} prices.
        {@render retryList()}
      </p>
    {:else if notice === "prices" && market.error}
      <p class="banner">
        Could not load prices for {market.label(market.error.key)}: {market.error.message}.
        {loaded.key === market.error.key ? "Showing the last prices that loaded." : `Showing ${market.label(loaded.key)} prices instead.`}
        {@render retryPrices()}
      </p>
    {:else if notice === "loading" && market.pending}
      <p class="banner info">Loading {market.label(market.pending)} prices. Showing {market.label(loaded.key)} prices until they arrive.</p>
    {/if}
  {/each}
{/if}

{#if world && view}
  <div class="notices" role="status">
    {#each nav.notices as notice (notice)}<p class="banner info">{NOTICES[notice]}</p>{/each}
    {#if comparisonNotice}<p class="banner info">{comparisonNotice}</p>{/if}
  </div>
{/if}

<!--
  One place for the comparison count and Clear, outside the branches below: whatever a branch shows instead of
  the zones (no houses, loading, errors, empty results), picks it keeps can still be counted and cleared.
-->
{#if scope && (compared.length || ranked.length)}
  <p class="comparing" id="compare-status">
    {#if compared.length === 0}
      Tick up to {MAX_COMPARED} zones to compare them side by side.
    {:else}
      {#if comparedZones.length === 1}1 zone picked.{:else if comparedZones.length > 1}Comparing {comparedZones.length} zones.{/if}
      {#if heldPicks}
        {heldPicks}{comparedZones.length ? " more" : ""} picked {heldPicks === 1 ? "zone is" : "zones are"} not shown until prices
        settle, and {heldPicks === 1 ? "stays" : "stay"} picked.
      {/if}
      {#if compared.length >= MAX_COMPARED}
        {MAX_COMPARED} is the most at once.
        {#if pickListed}
          Untick one to pick another.
        {:else if comparedZones.length > 1}
          Remove one in the comparison table, or clear the comparison, to pick another.
        {:else}
          Clear the comparison to pick another.
        {/if}
      {:else if ranked.length && compared.length === 1}
        Tick a second zone to compare them.
      {:else if ranked.length}
        You can add one more.
      {/if}
      <button id="compare-clear" class="clear" onclick={clearComparison}>Clear comparison</button>
    {/if}
  </p>
{/if}

{#if loadError}
  <p class="error" id="view-message" tabindex="-1">{loadError}</p>
{:else if !world || !view}
  <p class="empty" id="view-message" tabindex="-1">Loading world data…</p>
{:else if noHouses}
  <p class="empty" id="view-message" tabindex="-1">
    tk.gg lists no WoW Forever auction houses with prices right now, so there is nothing to rank.
    {@render retryList()}
  </p>
{:else if !book && listError}
  <p class="empty" id="view-message" tabindex="-1">Could not load the auction house list: {listError}. {@render retryList()}</p>
{:else if !book && market.error}
  <p class="empty" id="view-message" tabindex="-1">
    Could not load prices for {market.label(market.error.key)}: {market.error.message}. {@render retryPrices()}
  </p>
{:else if !book}
  <p class="empty" id="view-message" tabindex="-1">Loading prices…</p>
{:else if view.view !== "ranked"}
  <main>
    <TargetView
      {world}
      {found}
      {book}
      houses={loaded?.houses ?? []}
      {view}
      back={nav.back}
      rates={live.rates}
      fishing={nav.back.filter.skill}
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
  <p class="empty" id="view-message" tabindex="-1">Nothing to farm with these filters.</p>
{:else}
  {@const icons = book.icons}
  <main>
    <ZoneGrid
      zones={ranked}
      {mode}
      {minutes}
      selected={detail?.zone.id}
      href={(zone) => encodeFarmQuery({ ...view, zone })}
      onselect={(zone) => nav.go({ ...view, zone })}
      compared={comparedZones.map((z) => z.zone.id)}
      full={compared.length >= MAX_COMPARED}
      oncompare={toggleCompare}
      bind:showAll={showAllZones}
    />

    {#if comparedZones.length > 1}
      <ZoneComparison zones={comparedZones} kind={view.filter.kind} {minutes} {mode} onremove={removeCompared} />
    {/if}

    {#if detail}
      <article class="detail">
        <div class="detail-head">
          <div class="title">
            <h2>{detail.zone.name}</h2>
            <FarmActions {view} displayedZone={detail.zone.id} ongo={(next) => nav.go(next)} />
          </div>
          <div class="stats">
            <div><span>Per {text?.action}</span><strong><Money copper={detail.goldPerHour / detail.actionsPerHour} /></strong></div>
            {#if view.filter.kind === "fish" && detailYield}
              {@const best = detailYield.sources[0]}
              <div><span>Fish at · {formatPercent(best.catches)} of casts catch</span><strong>{best.source.name}</strong></div>
            {:else}
              <div><span>Spawns</span><strong>{detail.spawns}</strong></div>
            {/if}
            <div>
              <span>{capitalize(text?.actions ?? "")} in {minutes} min{detail.actionsPerHour < rate ? " · respawn-limited" : ""}</span>
              <strong>{formatCount(forSession(detail.actionsPerHour, minutes))}</strong>
            </div>
          </div>
        </div>

        <Workspace>
          {#snippet map()}
            <ZoneMap zone={detail.zone.id} outline={detail.zone.outline} sources={mapSources} {ranks} bind:highlight />
          {/snippet}
          {#snippet side()}
            <IncomeBreakdown zone={detail} {minutes} {mode} />
            <h3>Best loot</h3>
            <LootTable
              items={detailItems}
              {icons}
              {minutes}
              target={{ href: (id) => targetHref({ kind: "item", id }), onselect: (id) => chooseTarget({ kind: "item", id }) }}
            />
            <h3>{KIND_TEXT[view.filter.kind].sources} here</h3>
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
  Prices: <a href="https://auctionhouse.tk.gg/data/" target="_blank" rel="noreferrer">auctionhouse.tk.gg</a> · Loot: cmangos classic-db blended with <a href="https://github.com/foreverfraddons/forever-db" target="_blank" rel="noreferrer">forever-db</a> kill counts · Catches: <a href="https://azerothangler.com/catch-rates" target="_blank" rel="noreferrer">AzerothAngler</a> (Wowhead) · Spawns: pfQuest, forever-db · AH cut 5% applied, sales capped at 24h volume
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
    flex-grow: 1;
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
  .tabs button:focus-visible,
  .rank label:has(input:focus-visible) {
    outline: 2px solid var(--gold);
    outline-offset: 2px;
  }
  .rank {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.45rem;
    border: 0;
    color: var(--muted);
    font-size: 0.9rem;
  }
  .rank legend {
    float: left;
  }
  .controls .rank label {
    position: relative;
    gap: 0;
    padding: 0.3rem 0.7rem;
    border-radius: 7px;
    cursor: pointer;
  }
  /* The native radio keeps its keyboard and screen reader behavior; the label shows its state. */
  .rank input {
    position: absolute;
    inset: 0;
    opacity: 0;
    width: 100%;
    height: 100%;
    margin: 0;
    cursor: pointer;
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
  .tabs button.active,
  .controls .rank label.active {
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
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    width: min(100%, 30rem);
    gap: 0.5rem;
  }
  .stats div {
    display: grid;
    gap: 0.1rem;
    padding: 0.45rem 0.85rem;
    background: var(--bg);
    border-radius: 9px;
  }
  .stats span {
    color: var(--muted);
    font-size: 0.75rem;
  }
  .stats strong {
    font-size: 1.15rem;
  }

  .empty,
  .error {
    padding: 3rem 2rem;
    color: var(--muted);
  }
  .comparing {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 0.25rem 0.75rem;
    margin: 1rem 2rem 0;
    color: var(--muted);
    font-size: 0.85rem;
  }
  .clear {
    color: var(--gold);
    text-decoration: underline;
  }
  .clear:focus-visible {
    outline: 2px solid var(--gold);
    outline-offset: 2px;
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
    .comparing {
      margin-inline: 1rem;
    }
    .detail {
      padding: 1rem;
      overflow-x: auto;
    }
    .rate {
      margin-left: 0;
    }
  }
  @media (max-width: 760px) {
    .stats div {
      padding-inline: 0.6rem;
    }
    .stats strong {
      font-size: 1rem;
    }
  }
</style>
