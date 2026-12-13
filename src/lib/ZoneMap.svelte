<script module lang="ts">
  import type { ZoneSpawns } from "./world";

  const loaded = new Map<number, Promise<ZoneSpawns>>();
  function spawnsFor(zone: number): Promise<ZoneSpawns> {
    if (!loaded.has(zone)) {
      const request = fetch(`/data/spawns/${zone}.json`).then((r) => {
        if (!r.ok) throw new Error(`spawns for zone ${zone}: HTTP ${r.status}`);
        return r.json();
      });
      request.catch(() => loaded.delete(zone));
      loaded.set(zone, request);
    }
    return loaded.get(zone)!;
  }
</script>

<script lang="ts">
  import Pin from "./Pin.svelte";
  import type { SourceShare } from "./scoring";
  import { hideTip, moveTip, showTip } from "./tooltip.svelte";
  import { errorText } from "./errors";
  import { zoneMapUrl } from "./urls";
  import { sourceKey } from "./world";

  let {
    zone,
    sources,
    ranks,
    highlight = $bindable(),
  }: { zone: number; sources: SourceShare[]; ranks: Map<string, number>; highlight: string | undefined } = $props();

  let spawns: ZoneSpawns = $state({});
  let spawnError: string | undefined = $state();

  $effect(() => {
    const id = zone;
    spawnsFor(id).then(
      (s) => {
        if (id !== zone) return;
        spawns = s;
        spawnError = undefined;
      },
      (e) => {
        if (id !== zone) return;
        spawns = {};
        spawnError = errorText(e);
      },
    );
  });

  const layers = $derived(
    sources
      .map((share) => ({ share, source: share.source, key: sourceKey(share.source), points: spawns[sourceKey(share.source)] ?? [] }))
      .reverse(),
  );
  const shareByKey = $derived(new Map(layers.map((l) => [l.key, l.share])));

  function hover(e: MouseEvent) {
    const key = (e.target as Element).closest<HTMLElement>(".spot")?.dataset.key;
    const share = key ? shareByKey.get(key) : undefined;
    if (!share) return leave();
    if (highlight === key) return moveTip(e);
    highlight = key;
    showTip({ kind: "source", share }, e);
  }

  function leave() {
    highlight = undefined;
    hideTip();
  }
</script>

<div
  class="map"
  class:focused={highlight !== undefined}
  role="img"
  aria-label="Zone map with spawn points"
  onmousemove={hover}
  onmouseleave={leave}
>
  <img class="bg" src={zoneMapUrl(zone)} alt="" />
  {#if spawnError}<p class="note">Spawn points unavailable: {spawnError}</p>{/if}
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
        data-key={layer.key}
        role="img"
        aria-label={layer.source.name}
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
  .note {
    position: absolute;
    left: 0.75rem;
    bottom: 0.75rem;
    z-index: 3;
    padding: 0.3rem 0.6rem;
    border-radius: 6px;
    background: rgb(0 0 0 / 0.7);
    color: #ffb4b4;
    font-size: 0.8rem;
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
