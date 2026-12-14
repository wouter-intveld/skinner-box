<script lang="ts">
  import Money from "./Money.svelte";
  import Pin from "./Pin.svelte";
  import type { SourceShare } from "./scoring";
  import { wowheadUrl } from "./urls";
  import { describeSource } from "./format";
  import { sourceKey } from "./world";

  let {
    sources,
    ranks,
    highlight = $bindable(),
    onselect,
  }: {
    sources: SourceShare[];
    ranks: Map<string, number>;
    highlight: string | undefined;
    /** Called with a mob id; nodes cannot be a target. */
    onselect?: (mob: number) => void;
  } = $props();

  const SHOWN = 15;

  // The name link keeps opening Wowhead; the rest of a mob row opens the target farm.
  function select(e: MouseEvent, s: SourceShare) {
    if (s.source.kind === "mob" && !(e.target as Element).closest("a")) onselect?.(s.source.id);
  }
</script>

<ul>
  {#each sources.slice(0, SHOWN) as s (sourceKey(s.source))}
    {@const key = sourceKey(s.source)}
    <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
    <li
      class:lit={highlight === key}
      class:selectable={onselect && s.source.kind === "mob"}
      onmouseenter={() => (highlight = key)}
      onmouseleave={() => (highlight = undefined)}
      onclick={(e) => select(e, s)}
    >
      <span class="swatch" class:node={s.source.kind !== "mob"}><Pin source={s.source} rank={ranks.get(key)} /></span>
      <span class="name">
        <a href={wowheadUrl(s.source.kind === "mob" ? "npc" : "object", s.source.id)} target="_blank" rel="noreferrer">
          {s.source.name}
        </a>
        <span class="meta">{describeSource(s.source)} · {s.spawns} spawns</span>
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
  .selectable {
    cursor: pointer;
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
    justify-self: start;
    color: var(--text);
  }
  .meta {
    color: var(--muted);
    font-size: 0.78rem;
  }
</style>
