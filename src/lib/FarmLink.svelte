<script lang="ts">
  import { isPlainClick } from "./navigation.svelte";

  let { href, name, onselect }: { href: string; name: string; onselect: () => void } = $props();
</script>

<a
  class="farm-link"
  {href}
  aria-label="Where to farm {name}"
  title="Where to farm {name}"
  onclick={(e) => {
    if (!isPlainClick(e)) return;
    e.preventDefault();
    onselect();
  }}
>
  <svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="4.5" /><path d="M8 1.5v3M8 11.5v3M1.5 8h3M11.5 8h3" /></svg>
</a>

<style>
  .farm-link {
    display: inline-flex;
    flex: none;
    align-items: center;
    justify-content: center;
    width: 1.5rem;
    height: 1.5rem;
    border-radius: 6px;
    color: var(--muted);
  }
  .farm-link:hover {
    color: var(--gold);
    background: var(--panel-hi);
  }
  .farm-link:focus-visible {
    outline: 2px solid var(--gold);
    outline-offset: 1px;
  }
  svg {
    width: 14px;
    height: 14px;
    fill: none;
    stroke: currentColor;
    stroke-width: 1.5;
    stroke-linecap: round;
  }
</style>
