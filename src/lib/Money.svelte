<script lang="ts">
  let { copper }: { copper: number } = $props();
  const c = $derived(Math.round(copper));
  const g = $derived(Math.floor(c / 10000));
  const s = $derived(Math.floor((c % 10000) / 100));
  const cp = $derived(c % 100);
</script>

<span class="money">
  {#if g > 0}<span class="g">{g.toLocaleString()}<i></i></span>{/if}
  {#if g > 0 || s > 0}<span class="s">{s}<i></i></span>{/if}
  {#if g < 100}<span class="c">{cp}<i></i></span>{/if}
</span>

<style>
  .money {
    display: inline-flex;
    gap: 0.35em;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  span > i {
    display: inline-block;
    width: 0.62em;
    height: 0.62em;
    margin-left: 0.15em;
    border-radius: 50%;
    vertical-align: 0.02em;
  }
  .g i {
    background: radial-gradient(circle at 35% 35%, #fff3a8, #e8b923 55%, #8a6410);
  }
  .s i {
    background: radial-gradient(circle at 35% 35%, #ffffff, #c4ccd4 55%, #6d7680);
  }
  .c i {
    background: radial-gradient(circle at 35% 35%, #ffd2b0, #c8763c 55%, #6e3a14);
  }
</style>
