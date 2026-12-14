<script lang="ts">
  import Money from "./Money.svelte";
  import type { IncomeMode, ZoneResult } from "./scoring";
  import { forSession } from "./session";

  let { zone, minutes, mode }: { zone: ZoneResult; minutes: number; mode: IncomeMode } = $props();

  // Each row scales the unrounded hourly amount; Money rounds only what it shows.
  const bySource = $derived([
    { label: "Coin", perHour: zone.coinPerHour },
    { label: "Vendor", perHour: zone.vendorPerHour },
    { label: "Net auction", perHour: zone.auctionPerHour },
  ]);
  const byFrequency = $derived([
    { label: "Frequent items + coin", perHour: zone.frequentPerHour, ranks: mode === "frequent" },
    { label: "Infrequent items", perHour: zone.infrequentPerHour, ranks: false },
  ]);
</script>

{#snippet amounts(perHour: number)}
  <td><Money copper={perHour} /></td>
  <td><Money copper={forSession(perHour, minutes)} /></td>
{/snippet}

<section class="breakdown" aria-labelledby="breakdown-title">
  <h3 id="breakdown-title">Where the gold comes from</h3>
  <div class="layout">
    <table>
      <thead>
        <tr>
          <th scope="col"><span class="visually-hidden">Income</span></th>
          <th scope="col">Per hour</th>
          <th scope="col">In {minutes} min</th>
        </tr>
      </thead>
      <tbody>
        <tr class="total" class:ranks={mode === "expected"}>
          <th scope="row">Expected income</th>
          {@render amounts(zone.goldPerHour)}
        </tr>
        {#each bySource as row (row.label)}
          <tr class="part">
            <th scope="row">{row.label}</th>
            {@render amounts(row.perHour)}
          </tr>
        {/each}
      </tbody>
      <tbody>
        <tr class="division">
          <th scope="rowgroup" colspan="3">The same expected income, by frequency</th>
        </tr>
        {#each byFrequency as row (row.label)}
          <tr class="part" class:ranks={row.ranks}>
            <th scope="row">{row.label}</th>
            {@render amounts(row.perHour)}
          </tr>
        {/each}
      </tbody>
    </table>
    <div class="notes">
      <p>Frequent means at least one expected unit per hour per item, not one drop. Earnings aren’t guaranteed.</p>
      <p>Net auction is what the units the AH absorbs sell for after the 5% cut; vendor covers every other unit.</p>
      <p>Each amount is rounded on its own, so the parts may not add up exactly, and amounts of 100 gold or more show no copper.</p>
    </div>
  </div>
</section>

<style>
  .breakdown {
    margin-bottom: 1.5rem;
  }
  .breakdown h3 {
    margin-top: 0;
  }
  .layout {
    display: grid;
    grid-template-columns: minmax(0, 30rem) minmax(0, 1fr);
    gap: 0.75rem 1.5rem;
    align-items: start;
  }
  table {
    width: 100%;
    border-collapse: collapse;
    font-size: 0.9rem;
    font-variant-numeric: tabular-nums;
  }
  th,
  td {
    padding: 0.3rem 0.6rem;
    text-align: right;
    white-space: nowrap;
  }
  th[scope="row"],
  th[scope="rowgroup"] {
    text-align: left;
    font-weight: 400;
    white-space: normal;
  }
  thead th {
    color: var(--muted);
    font-size: 0.75rem;
    font-weight: 400;
  }
  tbody {
    border-top: 1px solid var(--line);
  }
  .total th,
  .total td {
    font-weight: 600;
  }
  .part th {
    padding-left: 1.4rem;
    color: var(--muted);
  }
  .division th {
    padding-top: 0.6rem;
    color: var(--muted);
    font-size: 0.75rem;
    text-transform: uppercase;
    letter-spacing: 0.08em;
  }
  tr.ranks th {
    color: var(--gold);
  }
  .notes {
    display: grid;
    gap: 0.4rem;
    max-width: 38rem;
    color: var(--muted);
    font-size: 0.8rem;
  }
  @media (max-width: 860px) {
    .layout {
      grid-template-columns: minmax(0, 1fr);
    }
  }
  @media (max-width: 480px) {
    th,
    td {
      padding-inline: 0.35rem;
    }
    .part th {
      padding-left: 0.9rem;
    }
  }
</style>
