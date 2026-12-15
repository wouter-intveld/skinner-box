<script lang="ts">
  import { tick } from "svelte";
  import { MAX_COMPARED, type ZonePicker } from "./comparison.svelte";

  let { picker }: { picker: ZonePicker } = $props();

  const picked = $derived(picker.picked);
  const shown = $derived(picker.compared.length);
  // Picks the rows on screen lack while results are unsettled (prices loading, no houses); they stay picked until prices settle.
  const held = $derived(picked.length - shown);
  // Only a pick whose checkbox the grid lists can be unticked.
  const pickListed = $derived(picker.listed.some((z) => picked.includes(z.zone.id)));

  // Clear leaves with the selection: focus moves to the first box that can start a new one, or, in a view
  // without zones, to the message that says why.
  async function clear() {
    picker.clear();
    await tick();
    (document.querySelector<HTMLElement>(".zone-grid .compare input") ?? document.getElementById("view-message"))?.focus();
  }
</script>

<p id="compare-status">
  {#if picked.length === 0}
    Tick up to {MAX_COMPARED} zones to compare them side by side.
  {:else}
    {#if shown === 1}1 zone picked.{:else if shown > 1}Comparing {shown} zones.{/if}
    {#if held}
      {held}{shown ? " more" : ""} picked {held === 1 ? "zone is" : "zones are"} not shown until prices
      settle, and {held === 1 ? "stays" : "stay"} picked.
    {/if}
    {#if picker.full}
      {MAX_COMPARED} is the most at once.
      {#if pickListed}
        Untick one to pick another.
      {:else if shown > 1}
        Remove one in the comparison table, or clear the comparison, to pick another.
      {:else}
        Clear the comparison to pick another.
      {/if}
    {:else if picker.zones.length && picked.length === 1}
      Tick a second zone to compare them.
    {:else if picker.zones.length}
      You can add one more.
    {/if}
    <button id="compare-clear" onclick={clear}>Clear comparison</button>
  {/if}
</p>

<style>
  p {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 0.25rem 0.75rem;
    margin: 1rem 2rem 0;
    color: var(--muted);
    font-size: 0.85rem;
  }
  button {
    color: var(--gold);
    text-decoration: underline;
  }
  button:focus-visible {
    outline: 2px solid var(--gold);
    outline-offset: 2px;
  }
  @media (max-width: 860px) {
    p {
      margin-inline: 1rem;
    }
  }
</style>
