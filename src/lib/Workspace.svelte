<script lang="ts">
  import type { Snippet } from "svelte";

  let { side, map }: { side: Snippet; map: Snippet } = $props();
</script>

<div class="workspace">
  <div class="map-col">{@render map()}</div>
  <div class="side">
    <div class="side-scroll">{@render side()}</div>
  </div>
</div>

<style>
  .workspace {
    display: grid;
    grid-template-columns: minmax(20rem, 1fr) minmax(0, 1.55fr);
    grid-template-areas: "side map";
    gap: 1.25rem;
  }
  .map-col {
    grid-area: map;
  }
  .side {
    grid-area: side;
    position: relative;
  }
  .side-scroll {
    position: absolute;
    inset: 0;
    overflow-y: auto;
    padding-right: 0.4rem;
  }
  .side-scroll :global(h3:first-child) {
    margin-top: 0;
  }
  @media (max-width: 1000px) {
    .workspace {
      grid-template-columns: minmax(0, 1fr);
      grid-template-areas: "map" "side";
    }
    .side-scroll {
      position: static;
      overflow: visible;
      padding-right: 0;
    }
  }
</style>
