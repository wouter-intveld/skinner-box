<script module lang="ts">
  import { iconUrl, mapperPinUrl } from "./urls";

  export const TOP_SOURCES = 4;

  const RANK_PINS = ["green", "blue", "purple", "red"];
  export const RANK_RINGS = ["#3ddc5a", "#3aa8ff", "#c060ff", "#ff4040"];
  const TRACKING_ICON: Record<string, string> = {
    herb: iconUrl("inv_misc_flower_02", "small"),
    ore: iconUrl("spell_nature_earthquake", "small"),
    fish: iconUrl("trade_fishing", "small"),
    pool: iconUrl("inv_misc_fish_02", "small"),
  };
</script>

<script lang="ts">
  import type { Source } from "./world";

  let { source, rank }: { source: Source; rank?: number } = $props();
</script>

{#if source.kind === "mob"}
  <img class="pin" src={mapperPinUrl(rank === undefined ? "yellow" : RANK_PINS[rank])} alt="" />
{:else}
  <span class="node" class:ranked={rank !== undefined} style:--ring={rank === undefined ? undefined : RANK_RINGS[rank]}>
    <img src={TRACKING_ICON[source.kind]} alt="" />
  </span>
{/if}

<style>
  .pin {
    display: block;
    width: 100%;
    height: 100%;
  }
  .node {
    display: block;
    width: 100%;
    height: 100%;
    border-radius: 50%;
    overflow: hidden;
    border: 1px solid rgb(0 0 0 / 0.85);
  }
  .node img {
    display: block;
    width: 100%;
    height: 100%;
    transform: scale(1.25);
  }
  .node.ranked {
    box-shadow:
      0 0 0 2px var(--ring),
      0 0 6px var(--ring);
  }
</style>
