<script lang="ts">
  import FarmLink from "./FarmLink.svelte";
  import Money from "./Money.svelte";
  import type { ItemYield } from "./scoring";
  import { isPlainClick } from "./navigation.svelte";
  import { forSession, formatCount } from "./session";
  import { hideTip, moveTip, showTip } from "./tooltip.svelte";
  import { UNKNOWN_ICON, wowheadUrl } from "./urls";
  import { QUALITY_COLORS } from "./world";

  let {
    items,
    icons,
    minutes,
    target,
  }: {
    items: ItemYield[];
    icons: Map<number, string>;
    /** Session length of the second line under each hourly figure. */
    minutes: number;
    /** Gives each row a link to the item's target farm. */
    target?: { href: (id: number) => string; onselect: (id: number) => void };
  } = $props();

  // Links in a row keep their own behavior; a click anywhere else in the row opens the target farm.
  function select(e: MouseEvent, id: number) {
    if (isPlainClick(e) && !(e.target as Element).closest("a")) target?.onselect(id);
  }

  const rate = (n: number) => (n < 0.1 ? "<0.1" : n.toFixed(n < 10 ? 1 : 0));
</script>

<div class="scroll">
<table>
  <caption>Second line: expected in {minutes} min</caption>
  <thead>
  <tr>
    <th>Item</th>
    <th>Per h</th>
    <th title="AH price after the 5% cut; dimmed prices are vendor prices, ~ marks an estimate from TSM's average">Each</th>
    <th>Value/h</th>
  </tr>
</thead>
  <tbody>
    {#each items as it (it.id)}
      <tr class:selectable={target} onclick={(e) => select(e, it.id)}>
        <td>
          <span class="name">
            <a
              href={wowheadUrl("item", it.id)}
              target="_blank"
              rel="noreferrer"
              class="item"
              style:color={QUALITY_COLORS[it.item.quality]}
              onmouseenter={(e) => showTip({ kind: "item", id: it.id }, e)}
              onmousemove={moveTip}
              onmouseleave={hideTip}
            >
              <img src={icons.get(it.id) ?? UNKNOWN_ICON} alt="" />
              {it.item.name}
            </a>
            {#if target}
              <FarmLink href={target.href(it.id)} name={it.item.name} onselect={() => target?.onselect(it.id)} />
            {/if}
          </span>
        </td>
        <td class="num">{rate(it.perHour)}<small class="session">{formatCount(forSession(it.perHour, minutes))}</small></td>
        <td
          class="num"
          class:muted={it.sold === 0}
          title={it.sold === 0
            ? "Vendor price"
            : `${it.estimated ? "No sales here in 24h: TSM average x sale rate" : "AH price"} after cut; ${rate(it.sold)} of ${rate(it.perHour)} per hour sell on the AH`}
        >
          {#if it.estimated}~{/if}<Money copper={it.each} />
        </td>
        <td class="num">
          <Money copper={it.goldPerHour} />
          <small class="session"><Money copper={forSession(it.goldPerHour, minutes)} /></small>
        </td>
      </tr>
    {/each}
  </tbody>
</table>
</div>

<style>
  .scroll {
    overflow-x: auto;
  }
  table {
    width: 100%;
    border-collapse: collapse;
  }
  caption {
    caption-side: top;
    text-align: left;
    padding: 0 0.5rem 0.2rem;
    color: var(--muted);
    font-size: 0.75rem;
  }
  .session {
    display: block;
    color: var(--muted);
    font-size: 0.75rem;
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
  .selectable {
    cursor: pointer;
  }
  .selectable:hover td {
    background: var(--bg);
  }
  .name {
    display: flex;
    align-items: center;
    gap: 0.3rem;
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
</style>
