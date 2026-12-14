<script lang="ts">
  import Money from "./Money.svelte";
  import type { IncomeMode, ZoneResult } from "./scoring";
  import { forSession } from "./session";
  import type { SourceKind } from "./world";

  let {
    zones,
    kind,
    minutes,
    mode,
    onremove,
  }: {
    /** The compared zones' current rows, in pick order. */
    zones: ZoneResult[];
    kind: SourceKind;
    minutes: number;
    mode: IncomeMode;
    onremove: (zone: number) => void;
  } = $props();

  type Amount = { label: string; perHour: (z: ZoneResult) => number; ranks?: IncomeMode };
  // Labels, grouping and wording follow the detail breakdown, so a column reads like that zone's own breakdown:
  // coin, vendor and net auction make up expected income, and frequency divides the same total again.
  const EXPECTED: Amount = { label: "Expected income", perHour: (z) => z.goldPerHour, ranks: "expected" };
  const BY_SOURCE: Amount[] = [
    { label: "Coin", perHour: (z) => z.coinPerHour },
    { label: "Vendor", perHour: (z) => z.vendorPerHour },
    { label: "Net auction", perHour: (z) => z.auctionPerHour },
  ];
  const BY_FREQUENCY: Amount[] = [
    { label: "Frequent items + coin", perHour: (z) => z.frequentPerHour, ranks: "frequent" },
    { label: "Infrequent items", perHour: (z) => z.infrequentPerHour },
  ];
  const session = (perHour: number) => forSession(perHour, minutes);
  const hourly = (perHour: number) => perHour;
</script>

{#snippet heading(title: string)}
  <tr class="division">
    <th scope="rowgroup">{title}</th>
    <td colspan={zones.length}></td>
  </tr>
{/snippet}

{#snippet row(amount: Amount, scale: (perHour: number) => number, kind: "total" | "part")}
  <tr class={kind} class:ranks={amount.ranks === mode}>
    <th scope="row">{amount.label}</th>
    {#each zones as z (z.zone.id)}<td><Money copper={scale(amount.perHour(z))} /></td>{/each}
  </tr>
{/snippet}

{#snippet period(title: string, scale: (perHour: number) => number, parts: Amount[])}
  <tbody>
    {@render heading(title)}
    {@render row(EXPECTED, scale, "total")}
    {#each parts as amount (amount.label)}{@render row(amount, scale, "part")}{/each}
  </tbody>
  <tbody>
    {@render heading("The same expected income, by frequency")}
    {#each BY_FREQUENCY as amount (amount.label)}{@render row(amount, scale, "part")}{/each}
  </tbody>
{/snippet}

<section class="comparison">
  <h3 id="comparison-title">Compare zones</h3>
  <!-- Each column's Remove button takes focus, which scrolls the region from the keyboard at narrow widths. -->
  <div class="scroll" role="region" aria-labelledby="comparison-title">
    <table>
      <thead>
        <tr>
          <th scope="col"><span class="visually-hidden">Income</span></th>
          {#each zones as z (z.zone.id)}<th scope="col" class="zone">{z.zone.name}</th>{/each}
        </tr>
        <tr class="actions">
          <td></td>
          {#each zones as z (z.zone.id)}
            <td>
              <button id="compare-remove-{z.zone.id}" class="remove" aria-label="Remove {z.zone.name}" onclick={() => onremove(z.zone.id)}>
                Remove
              </button>
            </td>
          {/each}
        </tr>
      </thead>
      {@render period(`In ${minutes} min`, session, [])}
      {@render period("Per hour", hourly, BY_SOURCE)}
      <tbody>
        <tr>
          <th scope="row">{kind === "fish" ? "Fishing areas" : "Spawns"}</th>
          {#each zones as z (z.zone.id)}<td>{z.spawns}</td>{/each}
        </tr>
      </tbody>
    </table>
  </div>
</section>

<style>
  .comparison {
    min-width: 0;
    background: var(--panel);
    border: 1px solid var(--line);
    border-radius: 14px;
    padding: 1.1rem 1.3rem 1.3rem;
  }
  .comparison h3 {
    margin-top: 0;
  }
  .scroll {
    /* The sticky label column's width; scroll padding keeps a focused column clear of it. */
    --labels: 11rem;
    overflow-x: auto;
    scroll-padding-inline-start: var(--labels);
    padding-bottom: 0.5rem;
    scrollbar-width: thin;
    scrollbar-color: var(--line) transparent;
  }
  .remove:focus-visible {
    outline: 2px solid var(--gold);
    outline-offset: 2px;
  }
  table {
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
  td,
  .zone {
    min-width: 8rem;
  }
  /* Row labels stay in view while the zone columns scroll under them. */
  th[scope="row"],
  th[scope="rowgroup"],
  thead tr > :first-child {
    position: sticky;
    left: 0;
    z-index: 1;
    background: var(--panel);
    text-align: left;
    font-weight: 400;
  }
  th[scope="row"],
  th[scope="rowgroup"],
  thead tr > :first-child {
    width: var(--labels);
    min-width: var(--labels);
    max-width: var(--labels);
  }
  th[scope="row"] {
    color: var(--muted);
    white-space: normal;
  }
  .zone {
    font-family: var(--display);
    font-size: 1.05rem;
    font-weight: 600;
    color: var(--gold);
  }
  .actions td {
    padding-top: 0;
  }
  .remove {
    color: var(--muted);
    font-size: 0.75rem;
    text-decoration: underline;
  }
  .remove:hover {
    color: var(--gold);
  }
  tbody {
    border-top: 1px solid var(--line);
  }
  .division th {
    padding-top: 0.6rem;
    color: var(--muted);
    font-size: 0.75rem;
    text-transform: uppercase;
    letter-spacing: 0.08em;
    white-space: normal;
  }
  .total th,
  .total td {
    font-weight: 600;
  }
  .total th {
    color: var(--text);
  }
  .part th {
    padding-left: 1.4rem;
  }
  tr.ranks th {
    color: var(--gold);
  }
  @media (max-width: 860px) {
    .comparison {
      padding: 1rem;
    }
  }
  @media (max-width: 480px) {
    .scroll {
      --labels: 7.5rem;
    }
    th,
    td {
      padding-inline: 0.35rem;
    }
    td,
    .zone {
      min-width: 6.5rem;
    }
    .part th {
      padding-left: 0.9rem;
    }
  }
</style>
