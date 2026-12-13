<script lang="ts">
  import Money from "./Money.svelte";
  import Pin from "./Pin.svelte";
  import type { SourceShare } from "./scoring";
  import { wowheadUrl } from "./urls";
  import { sourceKey, type Source } from "./world";

  let {
    sources,
    ranks,
    highlight = $bindable(),
  }: { sources: SourceShare[]; ranks: Map<string, number>; highlight: string | undefined } = $props();

  const SHOWN = 15;

  function describe(source: Source): string {
    if (source.kind !== "mob") return `skill ${source.skill}`;
    const [min, max] = source.level;
    return `lvl ${min}${max !== min ? `–${max}` : ""}${source.elite ? " elite" : ""}`;
  }
</script>

<ul>
  {#each sources.slice(0, SHOWN) as s (sourceKey(s.source))}
    {@const key = sourceKey(s.source)}
    <li class:lit={highlight === key} onmouseenter={() => (highlight = key)} onmouseleave={() => (highlight = undefined)}>
      <span class="swatch" class:node={s.source.kind !== "mob"}><Pin source={s.source} rank={ranks.get(key)} /></span>
      <span class="name">
        <a href={wowheadUrl(s.source.kind === "mob" ? "npc" : "object", s.source.id)} target="_blank" rel="noreferrer">
          {s.source.name}
        </a>
        <span class="meta">{describe(s.source)} · {s.spawns} spawns</span>
      </span>
      <Money copper={s.perAction} />
    </li>
  {/each}
</ul>

<style>
  ul {
    list-style: none;
    display: grid;
    gap: 0.15rem;
  }
  li {
    display: grid;
    grid-template-columns: auto 1fr auto;
    align-items: center;
    gap: 0.7rem;
    padding: 0.3rem 0.4rem;
    border-radius: 6px;
  }
  li:hover,
  li.lit {
    background: var(--bg);
  }
  .name {
    display: grid;
    line-height: 1.25;
  }
  .swatch {
    display: block;
    width: 13px;
    height: 13px;
    margin: 0 3px;
  }
  .swatch.node {
    width: 16px;
    height: 16px;
    margin: 0 1px;
  }
  a {
    color: var(--text);
  }
  .meta {
    color: var(--muted);
    font-size: 0.78rem;
  }
</style>
