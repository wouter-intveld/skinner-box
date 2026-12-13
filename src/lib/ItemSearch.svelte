<script lang="ts">
  import { UNKNOWN_ICON } from "./urls";
  import { QUALITY_COLORS, type World } from "./world";

  let { world, icons, onselect }: { world: World; icons: Map<number, string>; onselect: (item: number) => void } = $props();

  const MAX_RESULTS = 8;
  let query = $state("");
  let active = $state(0);
  let open = $state(false);

  const catalog = $derived(Object.entries(world.items).map(([id, item]) => ({ id: Number(id), item, lower: item.name.toLowerCase() })));
  const results = $derived.by(() => {
    const q = query.trim().toLowerCase();
    if (q.length < 2) return [];
    return catalog
      .filter((c) => c.lower.includes(q))
      .sort((a, b) => Number(b.lower.startsWith(q)) - Number(a.lower.startsWith(q)) || a.lower.localeCompare(b.lower))
      .slice(0, MAX_RESULTS);
  });

  function choose(id: number) {
    onselect(id);
    query = "";
    open = false;
  }

  function onkeydown(e: KeyboardEvent) {
    if (e.key === "ArrowDown") active = Math.min(active + 1, results.length - 1);
    else if (e.key === "ArrowUp") active = Math.max(active - 1, 0);
    else if (e.key === "Enter" && results[active]) choose(results[active].id);
    else if (e.key === "Escape") open = false;
    else return;
    e.preventDefault();
  }
</script>

<div class="search">
  <input
    type="search"
    placeholder="Target farm: search an item…"
    bind:value={query}
    oninput={() => {
      open = true;
      active = 0;
    }}
    onfocus={() => (open = true)}
    onblur={() => (open = false)}
    {onkeydown}
    role="combobox"
    aria-expanded={open && results.length > 0}
    aria-controls="item-results"
    aria-autocomplete="list"
  />
  {#if open && results.length}
    <ul id="item-results" role="listbox">
      {#each results as r, i (r.id)}
        <li role="option" aria-selected={i === active}>
          <button
            class:active={i === active}
            onmousedown={(e) => e.preventDefault()}
            onclick={() => choose(r.id)}
            onmouseenter={() => (active = i)}
            style:color={QUALITY_COLORS[r.item.quality]}
          >
            <img src={icons.get(r.id) ?? UNKNOWN_ICON} alt="" />
            {r.item.name}
          </button>
        </li>
      {/each}
    </ul>
  {/if}
</div>

<style>
  .search {
    position: relative;
    min-width: 16rem;
  }
  input {
    width: 100%;
    font: inherit;
    color: var(--text);
    background: var(--bg);
    border: 1px solid var(--line);
    border-radius: 8px;
    padding: 0.4rem 0.7rem;
  }
  input:focus {
    outline: none;
    border-color: var(--gold);
  }
  ul {
    position: absolute;
    z-index: 50;
    top: calc(100% + 4px);
    left: 0;
    right: 0;
    list-style: none;
    padding: 4px;
    background: var(--panel-hi);
    border: 1px solid var(--line);
    border-radius: 9px;
    box-shadow: 0 8px 24px rgb(0 0 0 / 0.5);
  }
  button {
    width: 100%;
    display: flex;
    align-items: center;
    gap: 0.55rem;
    padding: 0.3rem 0.5rem;
    border-radius: 6px;
    text-align: left;
    font-size: 0.9rem;
  }
  button.active {
    background: var(--bg);
  }
  img {
    width: 20px;
    height: 20px;
    border-radius: 4px;
    border: 1px solid #000;
  }
</style>
