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
        <th scope="rowgroup" colspan="3">
          <span class="heading">
            The same expected income, by frequency
            <span class="info">
              <button type="button" aria-label="About these amounts" aria-describedby="breakdown-notes">i</button>
              <span class="notes" id="breakdown-notes" role="tooltip">
                <span>Frequent means at least one expected unit per hour per item, not one drop. Earnings aren’t guaranteed.</span>
                <span>Net auction is what the units the AH absorbs sell for after the 5% cut; vendor covers every other unit.</span>
                <span>Each amount is rounded on its own, so the parts may not add up exactly, and amounts of 100 gold or more show no copper.</span>
              </span>
            </span>
          </span>
        </th>
      </tr>
      {#each byFrequency as row (row.label)}
        <tr class="part" class:ranks={row.ranks}>
          <th scope="row">{row.label}</th>
          {@render amounts(row.perHour)}
        </tr>
      {/each}
    </tbody>
  </table>
</section>

<style>
  .breakdown {
    margin-bottom: 1.5rem;
  }
  .breakdown h3 {
    margin-top: 0;
  }
  table {
    width: 100%;
    max-width: 30rem;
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
    position: relative;
    padding-top: 0.6rem;
    color: var(--muted);
    font-size: 0.75rem;
    text-transform: uppercase;
    letter-spacing: 0.08em;
  }
  tr.ranks th {
    color: var(--gold);
  }
  .heading {
    display: inline-flex;
    align-items: center;
    gap: 0.45rem;
  }
  /* The notes open below the whole heading row, so they never run past the table's edges. */
  .info button {
    display: inline-grid;
    place-items: center;
    width: 1.1rem;
    height: 1.1rem;
    font: italic 600 0.7rem/1 Georgia, serif;
    text-transform: none;
    color: var(--muted);
    background: transparent;
    border: 1px solid var(--line);
    border-radius: 50%;
    cursor: help;
  }
  .info button:hover,
  .info button:focus-visible {
    color: var(--gold);
    border-color: var(--gold);
  }
  .notes {
    position: absolute;
    top: 100%;
    left: 0;
    right: 0;
    z-index: 10;
    display: none;
    gap: 0.4rem;
    padding: 0.6rem 0.75rem;
    font-size: 0.8rem;
    line-height: 1.4;
    text-transform: none;
    letter-spacing: normal;
    color: var(--text);
    background: var(--panel-hi);
    border: 1px solid var(--line);
    border-radius: 6px;
    box-shadow: 0 6px 18px rgb(0 0 0 / 0.5);
  }
  .info:hover .notes,
  .info:focus-within .notes {
    display: grid;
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
