<script module lang="ts">
  import type { ZoneSpawns } from "./world";

  const loaded = new Map<number, Promise<ZoneSpawns>>();
  function spawnsFor(zone: number): Promise<ZoneSpawns> {
    if (!loaded.has(zone)) loaded.set(zone, fetch(`/data/spawns/${zone}.json`).then((r) => r.json()));
    return loaded.get(zone)!;
  }
</script>

<script lang="ts">
  import Pin from "./Pin.svelte";
  import type { SourceShare } from "./scoring";
  import { hideTip, moveTip, showTip } from "./tooltip.svelte";
  import { sourceKey } from "./world";

  let {
    zone,
    sources,
    ranks,
    highlight = $bindable(),
  }: { zone: number; sources: SourceShare[]; ranks: Map<string, number>; highlight: string | undefined } = $props();

  let spawns: ZoneSpawns = $state({});

  $effect(() => {
    const id = zone;
    spawnsFor(id).then((s) => {
      if (id === zone) spawns = s;
    });
  });

  const layers = $derived(
    sources
      .map((share) => ({ share, source: share.source, key: sourceKey(share.source), points: spawns[sourceKey(share.source)] ?? [] }))
      .reverse(),
  );
</script>

<div class="map" class:focused={highlight !== undefined}>
  <img class="bg" src="https://wow.zamimg.com/images/wow/classic/maps/enus/zoom/{zone}.jpg" alt="" />
  {#each layers as layer (layer.key)}
    {@const rank = ranks.get(layer.key)}
    {#each layer.points as [x, y], i (i)}
      <span
        class="spot"
        class:node={layer.source.kind !== "mob"}
        class:ranked={rank !== undefined}
        class:lit={highlight === layer.key}
        style:left="{x}%"
        style:top="{y}%"
        role="img"
        aria-label={layer.source.name}
        onmouseenter={(e) => {
          highlight = layer.key;
          showTip({ kind: "source", share: layer.share }, e);
        }}
        onmousemove={moveTip}
        onmouseleave={() => {
          highlight = undefined;
          hideTip();
        }}
      >
        <Pin source={layer.source} {rank} />
      </span>
    {/each}
  {/each}
</div>

<style>
  .map {
    position: relative;
    aspect-ratio: 3 / 2;
    border-radius: 10px;
    overflow: hidden;
    border: 1px solid var(--line);
    background: var(--bg);
  }
  .bg {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    filter: saturate(0.8) brightness(0.85);
  }
  .spot {
    --size: 11px;
    position: absolute;
    width: var(--size);
    height: var(--size);
    margin: calc(var(--size) / -2) 0 0 calc(var(--size) / -2);
    opacity: 0.85;
    transition:
      transform 0.12s,
      opacity 0.12s;
  }
  .spot.node {
    --size: 14px;
  }
  .spot.ranked {
    --size: 13px;
    opacity: 1;
    z-index: 1;
  }
  .spot.node.ranked {
    --size: 17px;
  }
  .focused .spot {
    opacity: 0.15;
  }
  .focused .spot.lit {
    opacity: 1;
    transform: scale(1.5);
    z-index: 2;
  }
  @media (max-width: 860px) {
    .spot {
      --size: 7px;
    }
    .spot.ranked {
      --size: 8px;
    }
    .spot.node {
      --size: 9px;
    }
    .spot.node.ranked {
      --size: 11px;
    }
  }
</style>
