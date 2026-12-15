<script lang="ts">
  import Pin from "./Pin.svelte";
  import { describeSource } from "./format";
  import type { Target } from "./target";
  import { UNKNOWN_ICON } from "./urls";
  import { QUALITY_COLORS, type Mob, type World, type Zone } from "./world";

  let {
    world,
    icons,
    onselect,
    onzone,
  }: { world: World; icons: Map<number, string>; onselect: (target: Target) => void; onzone: (zone: number) => void } = $props();

  type Entry =
    | { target: Target & { kind: "item" }; name: string; lower: string; color: string }
    | { target: Target & { kind: "mob" }; name: string; lower: string; color: string; mob: Mob }
    | { zone: Zone; name: string; lower: string; color: string };

  const keyOf = (entry: Entry) => ("zone" in entry ? `zone:${entry.zone.id}` : `${entry.target.kind}:${entry.target.id}`);

  const MAX_RESULTS = 8;
  let query = $state("");
  let active = $state(0);
  let open = $state(false);

  const catalog: Entry[] = $derived([
    ...world.zones.map((zone) => ({ zone, name: zone.name, lower: zone.name.toLowerCase(), color: "var(--text)" })),
    ...Object.entries(world.items).map(([id, item]) => ({
      target: { kind: "item" as const, id: Number(id) },
      name: item.name,
      lower: item.name.toLowerCase(),
      color: QUALITY_COLORS[item.quality],
    })),
    ...world.sources
      .filter((s): s is Mob => s.kind === "mob")
      .map((mob) => ({
        target: { kind: "mob" as const, id: mob.id },
        name: mob.name,
        lower: mob.name.toLowerCase(),
        color: mob.hostile ? "#ff6060" : "#ffd100",
        mob,
      })),
  ]);
  const results = $derived.by(() => {
    const q = query.trim().toLowerCase();
    if (q.length < 2) return [];
    return catalog
      .filter((c) => c.lower.includes(q))
      .sort((a, b) => Number(b.lower.startsWith(q)) - Number(a.lower.startsWith(q)) || a.lower.localeCompare(b.lower))
      .slice(0, MAX_RESULTS);
  });

  function choose(entry: Entry) {
    if ("zone" in entry) onzone(entry.zone.id);
    else onselect(entry.target);
    query = "";
    open = false;
  }

  function onkeydown(e: KeyboardEvent) {
    if (e.key === "ArrowDown") active = Math.min(active + 1, results.length - 1);
    else if (e.key === "ArrowUp") active = Math.max(active - 1, 0);
    else if (e.key === "Enter" && open && results[active]) choose(results[active]);
    else if (e.key === "Escape") open = false;
    else return;
    e.preventDefault();
  }
</script>

<div class="search">
  <input
    type="search"
    placeholder="Search for an item, mob or zone…"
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
    aria-controls="target-results"
    aria-autocomplete="list"
  />
  {#if open && results.length}
    <ul id="target-results" role="listbox">
      {#each results as r, i (keyOf(r))}
        <li role="option" aria-selected={i === active}>
          <button
            class:active={i === active}
            onmousedown={(e) => e.preventDefault()}
            onclick={() => choose(r)}
            onmouseenter={() => (active = i)}
          >
            {#if "mob" in r}
              <span class="pin"><Pin source={r.mob} /></span>
            {:else if "zone" in r}
              <span class="zone-mark"></span>
            {:else}
              <img src={icons.get(r.target.id) ?? UNKNOWN_ICON} alt="" />
            {/if}
            <span class="name" style:color={r.color}>{r.name}</span>
            <span class="kind">{"mob" in r ? `Mob · ${describeSource(r.mob)}` : "zone" in r ? (r.zone.forever ? "Zone · new in Forever" : "Zone") : "Item"}</span>
          </button>
        </li>
      {/each}
    </ul>
  {/if}
</div>

<style>
  .search {
    position: relative;
    flex: auto;
    width: 18rem;
    min-width: 0;
    max-width: 25rem;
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
  .pin {
    display: block;
    width: 14px;
    height: 14px;
    margin: 0 3px;
  }
  .zone-mark {
    width: 18px;
    height: 14px;
    margin: 0 1px;
    border: 2px solid var(--gold);
    border-radius: 3px;
    background: color-mix(in srgb, var(--gold) 15%, transparent);
  }
  .name {
    flex: 1;
  }
  .kind {
    color: var(--muted);
    font-size: 0.75rem;
    white-space: nowrap;
  }
</style>
