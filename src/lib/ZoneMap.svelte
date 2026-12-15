<script lang="ts">
  import Pin, { RANK_RINGS } from "./Pin.svelte";
  import type { SourceShare } from "./scoring";
  import { ZoneSpawnLoader } from "./spawns.svelte";
  import { hideTip, moveTip, showTip } from "./tooltip.svelte";
  import { zoneMapUrl } from "./urls";
  import { sourceKey, type Point, type Rect } from "./world";

  let {
    zone,
    outline,
    sources,
    ranks,
    highlight = $bindable(),
  }: {
    zone: number;
    /** The zone's border in percent of its map, drawn where no map image exists. */
    outline?: Point[][];
    sources: SourceShare[];
    ranks: Map<string, number>;
    highlight: string | undefined;
  } = $props();
  const outlinePath = $derived(outline?.map((loop) => `M${loop.map(([x, y]) => `${x} ${y}`).join("L")}Z`).join(" "));

  const spawnLoader = new ZoneSpawnLoader();
  $effect(() => {
    spawnLoader.show(zone);
  });
  const spawns = $derived(spawnLoader.spawns(zone));
  const spawnError = $derived(spawnLoader.error(zone));

  interface Layer {
    share: SourceShare;
    key: string;
    points: Point[];
    /** Open water has no spawn points; a subzone the map outlines shows as an area instead. */
    rect?: Rect;
  }

  const layers: Layer[] = $derived(
    sources
      .map((share) => ({
        share,
        key: sourceKey(share.source),
        points: spawns[sourceKey(share.source)] ?? [],
        rect: share.source.kind === "fish" ? share.source.rect : undefined,
      }))
      .reverse(),
  );
  const shareByKey = $derived(new Map(layers.map((l) => [l.key, l.share])));
  const lit = $derived(highlight === undefined ? undefined : layers.find((l) => l.key === highlight));

  function hover(e: MouseEvent) {
    const key = (e.target as Element).closest(".spot, .area")?.closest<HTMLElement>(".layer")?.dataset.key;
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
  {#if outlinePath}
    <svg class="bg outline" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><path d={outlinePath} /></svg>
    <p class="note muted">No map image for this zone yet: outline from forever-db</p>
  {:else}
    <img class="bg" src={zoneMapUrl(zone)} alt="" />
  {/if}
  {#if spawnError}<p class="note">Spawn points unavailable: {spawnError}</p>{/if}
  <!--
    Highlighting dims one wrapper and draws the lit source again on top. Restyling every
    spot instead cost over half a second of style recalculation in the densest zones.
  -->
  <div class="spots">
    <!-- Areas go below every pin, so a pin inside an area can still be hovered. -->
    {#each layers as layer (layer.key)}
      {#if layer.rect}{@render spots(layer, false)}{/if}
    {/each}
    {#each layers as layer (layer.key)}
      {#if !layer.rect}{@render spots(layer, false)}{/if}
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
    {#if layer.rect}
      {@const [left, top, right, bottom] = layer.rect}
      <span
        class="area"
        style:left="{left}%"
        style:top="{top}%"
        style:width="{right - left}%"
        style:height="{bottom - top}%"
        style:--ring={rank === undefined ? undefined : RANK_RINGS[rank]}
        role="img"
        aria-label={source.name}
      ></span>
    {/if}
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
  .outline path {
    fill: color-mix(in srgb, var(--gold) 22%, var(--panel));
    fill-rule: evenodd;
    stroke: color-mix(in srgb, var(--gold) 70%, transparent);
    stroke-width: 1.5;
    vector-effect: non-scaling-stroke;
  }
  .note.muted {
    color: var(--muted);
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
  .area {
    position: absolute;
    border: 2px dashed var(--ring, rgb(255 255 255 / 0.7));
    border-radius: 8px;
    background: color-mix(in srgb, var(--ring, #fff) 14%, transparent);
  }
  .lit .area {
    border-style: solid;
    background: color-mix(in srgb, var(--ring, #fff) 28%, transparent);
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
