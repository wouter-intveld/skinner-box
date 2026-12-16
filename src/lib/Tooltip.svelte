<script lang="ts">
  import Money from "./Money.svelte";
  import type { PriceBook } from "./prices";
  import { auctionSale, coinOf, fairPrice, skinningSkill, sourceLoot, unitValue } from "./scoring";
  import { formatCount } from "./session";
  import { TIP_MARGIN, tipLeft } from "./tipPosition";
  import { tooltip } from "./tooltip.svelte";
  import { unusualPrice } from "./tsm";
  import { KIND_TEXT, formatExpected, formatPercent } from "./format";
  import { UNKNOWN_ICON } from "./urls";
  import { QUALITY_COLORS, type Item, type World } from "./world";

  let { world, book }: { world: World; book: PriceBook } = $props();

  const BONDING = ["", "Binds when picked up", "Binds when equipped", "Binds when used", "Quest Item"];
  const SLOT: Record<number, string> = {
    1: "Head", 2: "Neck", 3: "Shoulder", 4: "Shirt", 5: "Chest", 6: "Waist", 7: "Legs", 8: "Feet", 9: "Wrist",
    10: "Hands", 11: "Finger", 12: "Trinket", 13: "One-Hand", 14: "Off Hand", 15: "Ranged", 16: "Back",
    17: "Two-Hand", 19: "Tabard", 20: "Chest", 21: "Main Hand", 22: "Off Hand", 23: "Held In Off-hand",
    24: "Projectile", 25: "Thrown", 26: "Ranged", 28: "Relic",
  };
  const WEAPON: Record<number, string> = {
    0: "Axe", 1: "Axe", 2: "Bow", 3: "Gun", 4: "Mace", 5: "Mace", 6: "Polearm", 7: "Sword", 8: "Sword",
    10: "Staff", 13: "Fist Weapon", 15: "Dagger", 16: "Thrown", 18: "Crossbow", 19: "Wand", 20: "Fishing Pole",
  };
  const ARMOR: Record<number, string> = { 1: "Cloth", 2: "Leather", 3: "Mail", 4: "Plate", 6: "Shield" };
  const STAT: Record<number, string> = { 0: "Mana", 1: "Health", 3: "Agility", 4: "Strength", 5: "Intellect", 6: "Spirit", 7: "Stamina" };
  const SCHOOL = ["", "Holy", "Fire", "Nature", "Frost", "Shadow", "Arcane"];
  const WEAPON_CLASS = 2;
  const ARMOR_CLASS = 4;
  const CONTAINER_CLASS = 1;

  let width = $state(0);
  let height = $state(0);
  let viewportWidth = $state(0);
  let viewportHeight = $state(0);
  const left = $derived(tipLeft(tooltip.x, width, viewportWidth));
  const top = $derived(Math.max(4, Math.min(tooltip.y + 12, viewportHeight - height - 4)));

  const itemType = (item: Item) =>
    item.cls === WEAPON_CLASS ? WEAPON[item.sub] : item.cls === ARMOR_CLASS ? ARMOR[item.sub] : undefined;
  const signed = (v: number) => (v > 0 ? `+${v}` : `${v}`);
  const SOURCE_DROPS = 8;
  const LISTING_GAP = 1.25;
</script>

<svelte:window bind:innerWidth={viewportWidth} bind:innerHeight={viewportHeight} />

{#if tooltip.tip}
  <div
    class="tooltip"
    class:source={tooltip.tip.kind === "source"}
    style:left="{left}px"
    style:--tip-room="{2 * TIP_MARGIN}px"
    style:top="{top}px"
    bind:offsetWidth={width}
    bind:offsetHeight={height}
  >
    {#if tooltip.tip.kind === "item"}
      {@const id = tooltip.tip.id}
      {@const item = world.items[id]}
      {@const price = book.prices.get(id)}
      <div class="title-row">
        {#if book.icons.get(id)}<img src={book.icons.get(id)} alt="" />{/if}
        <p class="name" style:color={QUALITY_COLORS[item.quality]}>{item.name}</p>
      </div>
      {#if item.bonding}<p>{BONDING[item.bonding]}</p>{/if}
      {#if item.unique}<p>Unique</p>{/if}
      {#if item.cls === CONTAINER_CLASS && item.bagSlots}<p>{item.bagSlots} Slot Bag</p>{/if}
      {#if SLOT[item.slot] && (item.cls === WEAPON_CLASS || item.cls === ARMOR_CLASS)}
        <p class="split"><span>{SLOT[item.slot]}</span><span>{itemType(item) ?? ""}</span></p>
      {/if}
      {#if item.damage}
        {@const [min, max, school] = item.damage}
        <p class="split">
          <span>{min} - {max} {SCHOOL[school] ? `${SCHOOL[school]} ` : ""}Damage</span>
          <span>Speed {(item.speed / 1000).toFixed(2)}</span>
        </p>
        <p>({((min + max) / 2 / (item.speed / 1000)).toFixed(1)} damage per second)</p>
      {/if}
      {#if item.armor}<p>{item.armor} Armor</p>{/if}
      {#if item.block}<p>{item.block} Block</p>{/if}
      {#each item.stats as [type, value] (type)}
        {#if STAT[type]}<p>{signed(value)} {STAT[type]}</p>{/if}
      {/each}
      {#each item.resistances as [school, value] (school)}
        <p>{signed(value)} {SCHOOL[school]} Resistance</p>
      {/each}
      {#if item.randomEnchant}<p class="green">&lt;Random enchantment&gt;</p>{/if}
      {#if item.durability}<p>Durability {item.durability} / {item.durability}</p>{/if}
      {#if item.requiredLevel > 1}<p>Requires Level {item.requiredLevel}</p>{/if}
      {#if item.description}<p class="flavor">"{item.description}"</p>{/if}
      {#if item.vendor}<p class="money-line">Sell Price: <Money copper={item.vendor} /></p>{/if}
      {#if price && !item.soulbound}
        <div class="market">
          <p class="money-line">Auction: <Money copper={fairPrice(price)} /></p>
          {#if price.ask > fairPrice(price) * LISTING_GAP}
            <p class="money-line dim">Lowest listing now: <Money copper={price.ask} /></p>
          {/if}
          <p>Sold last 24h: {price.vol24.toLocaleString()}</p>
          {#if price.tsm}
            {@const unusual = unusualPrice(fairPrice(price), price.tsm)}
            {@const sale = auctionSale(item, price)}
            <p class="money-line">TSM region average: <Money copper={price.tsm.price} /></p>
            <p>TSM sale rate: {formatPercent(price.tsm.saleRate)}</p>
            {#if unusual}<p class="unusual">Well {unusual} the usual price</p>{/if}
            {#if sale?.estimated}<p class="money-line">Counts as: <Money copper={sale.each} /> (TSM estimate)</p>{/if}
          {/if}
        </div>
      {/if}
    {:else}
      {@const { source: s, spawns, perHour, catches, skin } = tooltip.tip.placement}
      {@const text = KIND_TEXT[s.kind]}
      {@const coin = coinOf(s, world)}
      <!-- Open water loot is per catch, while its value per cast counts the casts that catch nothing. -->
      {@const per = s.kind === "fish" ? "catch" : text.action}
      <!-- An item can both drop and be skinned, so skins keep their own rows. -->
      {@const drops = [...sourceLoot(s, world).map((l) => ({ l, skinned: false })), ...(skin ?? []).map((l) => ({ l, skinned: true }))]
        .map(({ l: [id, n], skinned }) => {
          const each = unitValue(world.items[id], book.prices.get(id));
          return { id, n, skinned, item: world.items[id], each, value: n * each };
        })
        .sort((a, b) => b.value - a.value)}
      {@const total = drops.reduce((sum, d) => sum + d.value, coin)}
      <p class="name" style:color={s.kind !== "mob" ? "#fff" : s.hostile ? "#ff2020" : "#ffd100"}>{s.name}</p>
      {#if s.kind === "mob"}
        <p>Level {s.level[0]}{s.level[1] !== s.level[0] ? `-${s.level[1]}` : ""}{s.elite ? " (Elite)" : ""}</p>
        {#if skin}<p>Requires {KIND_TEXT.skin.skill} ({skinningSkill(s)})</p>{/if}
        <p class="dim">{s.hostile ? "Hostile" : "Neutral"} · {spawns} spawns in this zone</p>
      {:else if s.kind === "fish"}
        <p>Requires {text.skill}{s.skill > 0 ? ` (${s.skill})` : ""}</p>
        <p class="dim">Open water · {formatPercent(catches)} of casts catch something at your skill</p>
      {:else if s.kind === "pool"}
        <p>Requires {text.skill} for this zone</p>
        <p class="dim">{s.catches} catches per pool · {spawns} spots in this zone</p>
      {:else}
        <p>Requires {text.skill}{s.skill ? ` (${s.skill})` : ""}</p>
        <p class="dim">{spawns} spots in this zone, about {formatCount(perHour ?? spawns)} nodes per hour</p>
      {/if}
      <p class="money-line gold">Per {text.action}: <Money copper={catches * total} /></p>
      {#if drops.length}
        <table class="drops">
          <thead>
            <tr><th colspan="2"></th><th>Drops</th><th>Each</th><th>Per {per}</th></tr>
          </thead>
          <tbody>
            {#each drops.slice(0, SOURCE_DROPS) as d (`${d.id}:${d.skinned}`)}
              <tr>
                <td><img src={book.icons.get(d.id) ?? UNKNOWN_ICON} alt="" /></td>
                <td class="drop-name" style:color={QUALITY_COLORS[d.item.quality]}>{d.item.name}</td>
                <td class="odds">{formatExpected(d.n, d.skinned ? "skin" : per)}</td>
                <td class="val each"><Money copper={d.each} /></td>
                <td class="val"><Money copper={d.value} /></td>
              </tr>
            {/each}
          </tbody>
        </table>
        {#if drops.length > SOURCE_DROPS}<p class="dim">+{drops.length - SOURCE_DROPS} more drops</p>{/if}
      {/if}
      {#if coin}<p class="money-line">Coin: <Money copper={coin} /></p>{/if}
    {/if}
  </div>
{/if}

<style>
  .tooltip {
    position: fixed;
    z-index: 100;
    max-width: min(400px, calc(100vw - var(--tip-room)));
    min-width: 180px;
    padding: 7px 10px 8px;
    pointer-events: none;
    font-family: "Arial Narrow", Arial, sans-serif;
    font-size: 13px;
    line-height: 1.35;
    color: #fff;
    background: linear-gradient(180deg, rgb(10 12 38 / 0.94), rgb(3 4 18 / 0.94));
    border: 1px solid #a7a7a7;
    border-radius: 5px;
    box-shadow:
      inset 0 0 0 1px rgb(0 0 0 / 0.9),
      inset 0 0 0 2px rgb(120 120 140 / 0.35),
      0 4px 18px rgb(0 0 0 / 0.6);
  }
  /* A fixed width lets the drop table give way at the item names, so long prices never push the
     per-kill column outside the tooltip. */
  .tooltip.source {
    width: min(400px, calc(100vw - var(--tip-room)));
  }
  .title-row {
    display: flex;
    align-items: flex-start;
    gap: 8px;
  }
  .title-row img {
    width: 30px;
    height: 30px;
    margin: 1px 0 3px -2px;
    border: 1px solid #000;
    border-radius: 3px;
  }
  .name {
    font-family: Georgia, "Times New Roman", serif;
    font-size: 15px;
  }
  .split {
    display: flex;
    justify-content: space-between;
    gap: 2rem;
  }
  .green {
    color: #1eff00;
  }
  .flavor {
    color: #ffd100;
  }
  .money-line {
    display: flex;
    gap: 0.4em;
  }
  .dim {
    color: #9a9aa8;
  }
  .gold {
    color: #ffd100;
    margin-top: 3px;
  }
  .drops {
    margin: 4px 0 2px;
    border-collapse: collapse;
    width: 100%;
  }
  .drops td {
    padding: 1px 0;
    white-space: nowrap;
  }
  .drops th {
    padding-bottom: 2px;
    font-weight: normal;
    font-size: 11px;
    color: #9a9aa8;
    text-align: right;
  }
  .drops th:not(:last-child) {
    padding-right: 10px;
  }
  .each {
    color: #c8c8d0;
    padding-right: 10px !important;
  }
  .drops img {
    display: block;
    width: 16px;
    height: 16px;
    margin-right: 5px;
    border: 1px solid #000;
  }
  .drop-name {
    width: 100%;
    max-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    padding-right: 10px !important;
  }
  .odds {
    color: #c8c8d0;
    text-align: right;
    padding-right: 10px !important;
  }
  .val {
    text-align: right;
  }
  .unusual {
    color: #ffb347;
  }
  .market {
    margin-top: 5px;
    padding-top: 4px;
    border-top: 1px solid rgb(167 167 167 / 0.3);
    color: #8ec5ff;
  }
</style>
