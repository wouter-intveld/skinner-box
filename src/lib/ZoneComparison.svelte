<script lang="ts">
  import { tick } from "svelte";
  import Money from "./Money.svelte";
  import type { ZonePicker } from "./comparison.svelte";
  import { BY_FREQUENCY, BY_SOURCE, EXPECTED, type IncomeLine } from "./income";
  import type { IncomeMode } from "./scoring";
  import { forSession } from "./session";
  import type { SourceKind } from "./world";

  let { picker, kind, minutes, mode }: { picker: ZonePicker; kind: SourceKind; minutes: number; mode: IncomeMode } = $props();

  const zones = $derived(picker.compared);

  // Focus takes the removed column's place, or moves to the grid once the table closes.
  async function remove(zone: number) {
    const index = zones.findIndex((z) => z.zone.id === zone);
    picker.toggle(zone);
    const left = picker.compared.map((z) => z.zone.id);
    await tick();
    const next =
      left.length > 1
        ? document.getElementById(`compare-remove-${left[Math.min(index, left.length - 1)]}`)
        : (document.getElementById(`compare-${left[0]}`) ?? document.getElementById("compare-clear"));
    next?.focus();
  }
</script>

{#snippet heading(title: string)}
  <tr class="division">
    <th scope="rowgroup">{title}</th>
    <td colspan={zones.length}></td>
  </tr>
{/snippet}

{#snippet row(line: IncomeLine, span: number, kind: "total" | "part")}
  <tr class={kind} class:ranks={line.ranks === mode}>
    <th scope="row">{line.label}</th>
    {#each zones as z (z.zone.id)}<td><Money copper={forSession(line.perHour(z), span)} /></td>{/each}
  </tr>
{/snippet}

{#snippet period(title: string, span: number, parts: IncomeLine[])}
  <tbody>
    {@render heading(title)}
    {@render row(EXPECTED, span, "total")}
    {#each parts as line (line.label)}{@render row(line, span, "part")}{/each}
  </tbody>
  <tbody>
    {@render heading("The same expected income, by frequency")}
    {#each BY_FREQUENCY as line (line.label)}{@render row(line, span, "part")}{/each}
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
              <button id="compare-remove-{z.zone.id}" class="remove" aria-label="Remove {z.zone.name}" onclick={() => remove(z.zone.id)}>
                Remove
              </button>
            </td>
          {/each}
        </tr>
      </thead>
      {@render period(`In ${minutes} min`, minutes, [])}
      {@render period("Per hour", 60, BY_SOURCE)}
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
