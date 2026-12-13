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
  import { sourceKey, type Point } from "./world";

  let {
    zone,
    sources,
    ranks,
    highlight = $bindable(),
  }: { zone: number; sources: SourceShare[]; ranks: Map<string, number>; highlight: string | undefined } = $props();

  // Each result carries its zone, so the previous zone's points never show while the next one loads,
  // and a late response for a zone that is no longer shown is dropped instead of replacing the current one.
  let loaded: { zone: number; spawns: ZoneSpawns } | undefined = $state.raw();
  let failed: { zone: number; message: string } | undefined = $state.raw();
  const spawns: ZoneSpawns = $derived(loaded?.zone === zone ? loaded.spawns : {});
  const spawnError = $derived(failed?.zone === zone ? failed.message : undefined);

  $effect(() => {
    const id = zone;
    spawnsFor(id).then(
      (s) => {
        if (id !== zone) return;
        loaded = { zone: id, spawns: s };
        failed = undefined;
      },
      (e) => {
        if (id === zone) failed = { zone: id, message: errorText(e) };
      },
    );
  });

  interface Layer {
    share: SourceShare;
    key: string;
    points: Point[];
  }

  const layers: Layer[] = $derived(
    sources.map((share) => ({ share, key: sourceKey(share.source), points: spawns[sourceKey(share.source)] ?? [] })).reverse(),
  );
  const shareByKey = $derived(new Map(layers.map((l) => [l.key, l.share])));
  const lit = $derived(highlight === undefined ? undefined : layers.find((l) => l.key === highlight));

  function hover(e: MouseEvent) {
    const key = (e.target as Element).closest(".spot")?.closest<HTMLElement>(".layer")?.dataset.key;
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
  <!--
    Highlighting dims one wrapper and draws the lit source again on top. Restyling every
    spot instead cost over half a second of style recalculation in the densest zones.
  -->
  <div class="spots">
    {#each layers as layer (layer.key)}
      {@render spots(layer, false)}
    {/each}
  </div>
  {#if lit}
    {@render spots(lit, true)}
  {/if}
</div>

{#snippet spots(layer: Layer, overlay: boolean)}
  {@const rank = ranks.get(layer.key)}
  {@const source = layer.share.source}
  <div
    class="layer"
    class:node={source.kind !== "mob"}
    class:ranked={rank !== undefined}
    class:lit={overlay}
    data-key={layer.key}
    aria-hidden={overlay || undefined}
  >
    {#each layer.points as [x, y], i (i)}
      <span class="spot" style:left="{x}%" style:top="{y}%" role="img" aria-label={source.name}>
        <Pin {source} {rank} />
      </span>
    {/each}
  </div>
{/snippet}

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
  .spots {
    position: absolute;
    inset: 0;
    transition: opacity 0.12s;
  }
  .focused .spots {
    opacity: 0.15;
  }
  .layer {
    display: contents;
  }
  .spot {
    --size: 11px;
    position: absolute;
    width: var(--size);
    height: var(--size);
    margin: calc(var(--size) / -2) 0 0 calc(var(--size) / -2);
    opacity: 0.85;
  }
  .node .spot {
    --size: 14px;
  }
  .ranked .spot {
    --size: 13px;
    opacity: 1;
    z-index: 1;
  }
  .node.ranked .spot {
    --size: 17px;
  }
  .lit .spot {
    opacity: 1;
    transform: scale(1.5);
    z-index: 2;
    animation: pop 0.12s;
  }
  @keyframes pop {
    from {
      transform: scale(1);
    }
  }
  @media (max-width: 860px) {
    .spot {
      --size: 7px;
    }
    .ranked .spot {
      --size: 8px;
    }
    .node .spot {
      --size: 9px;
    }
    .node.ranked .spot {
      --size: 11px;
    }
  }
</style>
