<script lang="ts">
  import Money from "./Money.svelte";
  import { shortCopper } from "./format";
  import type { PriceHistory, PricePoint } from "./history";

  let { history }: { history: PriceHistory } = $props();

  const W = 460;
  const LEFT = 46;
  const RIGHT = 8;
  const PRICE_TOP = 8;
  const PRICE_BOTTOM = 128;
  const VOLUME_TOP = 138;
  const VOLUME_BOTTOM = 172;
  const H = 190;
  const DAY = 24 * 3600_000;

  let hover: number | undefined = $state();

  const points = $derived(history.points);
  const t0 = $derived(points[0].t);
  const t1 = $derived(points[points.length - 1].t);
  const prices = $derived(points.flatMap((p) => [p.ask, p.avg]).filter((v): v is number => v !== null));
  const range = $derived.by(() => {
    const lo = Math.min(...prices);
    const hi = Math.max(...prices);
    const pad = (hi - lo || hi * 0.2 || 1) * 0.08;
    return { lo: Math.max(0, lo - pad), hi: hi + pad };
  });
  const maxSold = $derived(Math.max(1, ...points.map((p) => p.sold ?? 0)));

  const x = (t: number) => LEFT + ((t - t0) / Math.max(1, t1 - t0)) * (W - LEFT - RIGHT);
  const y = (v: number) => PRICE_BOTTOM - ((v - range.lo) / (range.hi - range.lo)) * (PRICE_BOTTOM - PRICE_TOP);

  // A missing snapshot (Blizzard skips an hour now and then) breaks the line instead of bridging it.
  const askPath = $derived.by(() => {
    let d = "";
    let prev: PricePoint | undefined;
    for (const p of points) {
      if (p.ask === null) {
        prev = undefined;
        continue;
      }
      const joined = prev && p.t - prev.t <= history.step * 1.5;
      d += `${joined ? "L" : "M"}${x(p.t).toFixed(1)},${y(p.ask).toFixed(1)}`;
      prev = p;
    }
    return d;
  });
  const barWidth = $derived(Math.max(1, ((W - LEFT - RIGHT) / points.length) * 0.7));
  const ticks = $derived([range.hi, (range.lo + range.hi) / 2, range.lo]);

  const daily = $derived(history.step >= DAY);
  const day = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short" });
  const hour = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  const shown = $derived(points[hover ?? points.length - 1]);

  function onpointermove(e: PointerEvent) {
    const box = (e.currentTarget as SVGSVGElement).getBoundingClientRect();
    const t = t0 + (((e.clientX - box.left) / box.width) * W - LEFT) / (W - LEFT - RIGHT) * (t1 - t0);
    let best = 0;
    for (let i = 1; i < points.length; i++) if (Math.abs(points[i].t - t) < Math.abs(points[best].t - t)) best = i;
    hover = best;
  }
</script>

<div class="chart">
  <svg viewBox="0 0 {W} {H}" role="img" aria-label="Price history" {onpointermove} onpointerleave={() => (hover = undefined)}>
    {#each ticks as v (v)}
      <line class="grid" x1={LEFT} x2={W - RIGHT} y1={y(v)} y2={y(v)} />
      <text class="axis" x={LEFT - 6} y={y(v) + 3.5} text-anchor="end">{shortCopper(v)}</text>
    {/each}
    <line class="grid" x1={LEFT} x2={W - RIGHT} y1={VOLUME_BOTTOM} y2={VOLUME_BOTTOM} />
    {#each points as p (p.t)}
      {#if p.sold}
        {@const h = (p.sold / maxSold) * (VOLUME_BOTTOM - VOLUME_TOP)}
        <rect class="volume" x={x(p.t) - barWidth / 2} y={VOLUME_BOTTOM - h} width={barWidth} height={h} />
      {/if}
    {/each}
    <path class="ask" d={askPath} />
    {#each points as p (p.t)}
      {#if p.avg !== null}<circle class="avg" cx={x(p.t)} cy={y(p.avg)} r={daily ? 2.2 : 1.4} />{/if}
    {/each}
    {#if hover !== undefined}
      <line class="cursor" x1={x(shown.t)} x2={x(shown.t)} y1={PRICE_TOP} y2={VOLUME_BOTTOM} />
      {#if shown.ask !== null}<circle class="ask-dot" cx={x(shown.t)} cy={y(shown.ask)} r="3" />{/if}
    {/if}
    <text class="axis" x={LEFT} y={H - 4}>{day.format(t0)}</text>
    <text class="axis" x={W - RIGHT} y={H - 4} text-anchor="end">{day.format(t1)}</text>
  </svg>

  <dl class="readout">
    <div class="when">{hover === undefined ? "Latest" : ""} {daily ? day.format(shown.t) : hour.format(shown.t)}</div>
    <div><dt class="ask-key">Lowest listing</dt><dd>{#if shown.ask !== null}<Money copper={shown.ask} />{:else}–{/if}</dd></div>
    <div><dt class="avg-key">Avg sold</dt><dd>{#if shown.avg !== null}<Money copper={shown.avg} />{:else}–{/if}</dd></div>
    <div><dt class="volume-key">Sold</dt><dd>{shown.sold?.toLocaleString() ?? "–"}</dd></div>
  </dl>
</div>

<style>
  .chart {
    display: grid;
    gap: 0.4rem;
  }
  svg {
    display: block;
    width: 100%;
    height: auto;
    touch-action: none;
  }
  .grid {
    stroke: var(--line);
    stroke-width: 1;
  }
  .axis {
    fill: var(--muted);
    font-size: 10px;
  }
  .volume {
    fill: rgb(142 197 255 / 0.35);
  }
  .ask {
    fill: none;
    stroke: var(--gold);
    stroke-width: 1.6;
    stroke-linejoin: round;
  }
  .avg {
    fill: #8ec5ff;
  }
  .cursor {
    stroke: var(--muted);
    stroke-dasharray: 2 3;
  }
  .ask-dot {
    fill: var(--gold);
    stroke: var(--bg);
    stroke-width: 1.5;
  }
  .readout {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 0.3rem 1rem;
    font-size: 0.8rem;
  }
  .readout div {
    display: flex;
    gap: 0.4rem;
  }
  .when {
    color: var(--muted);
    min-width: 9.5rem;
  }
  dt {
    color: var(--muted);
  }
  dt::before {
    content: "";
    display: inline-block;
    width: 0.6em;
    height: 0.6em;
    margin-right: 0.35em;
    border-radius: 2px;
  }
  .ask-key::before {
    background: var(--gold);
  }
  .avg-key::before {
    background: #8ec5ff;
    border-radius: 50%;
  }
  .volume-key::before {
    background: rgb(142 197 255 / 0.35);
  }
  dd {
    font-variant-numeric: tabular-nums;
  }
</style>
