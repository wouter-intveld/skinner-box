<script lang="ts">
  import FarmLink from "./FarmLink.svelte";
  import Money from "./Money.svelte";
  import Pin from "./Pin.svelte";
  import type { SourceShare } from "./scoring";
  import { sourceUrl } from "./urls";
  import { describeSource, describeSpawns, formatPercent } from "./format";
  import { isPlainClick } from "./navigation.svelte";
  import { sourceKey } from "./world";

  let {
    sources,
    ranks,
    highlight = $bindable(),
    target,
  }: {
    sources: SourceShare[];
    ranks: Map<string, number>;
    highlight: string | undefined;
    /** Gives each mob row a link to the mob's target farm; nodes, fishing areas and pools cannot be a target. */
    target?: { href: (mob: number) => string; onselect: (mob: number) => void };
  } = $props();

  const SHOWN = 15;

  // Links in a row keep their own behavior; a click anywhere else in a mob row opens the target farm.
  function select(e: MouseEvent, s: SourceShare) {
    if (isPlainClick(e) && s.source.kind === "mob" && !(e.target as Element).closest("a")) target?.onselect(s.source.id);
  }
</script>

<ul>
  {#each sources.slice(0, SHOWN) as s (sourceKey(s.source))}
    {@const key = sourceKey(s.source)}
    {@const url = sourceUrl(s.source)}
    <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
    <li
      class:lit={highlight === key}
      class:selectable={target && s.source.kind === "mob"}
      onmouseenter={() => (highlight = key)}
      onmouseleave={() => (highlight = undefined)}
      onclick={(e) => select(e, s)}
    >
      <span class="swatch" class:node={s.source.kind !== "mob"}><Pin source={s.source} rank={ranks.get(key)} /></span>
      <span class="name">
        <span class="links">
          {#if url}
            <a href={url} target="_blank" rel="noreferrer">{s.source.name}</a>
          {:else}
            <span>{s.source.name}</span>
          {/if}
          {#if target && s.source.kind === "mob"}
            <FarmLink href={target.href(s.source.id)} name={s.source.name} onselect={() => target?.onselect(s.source.id)} />
          {/if}
        </span>
        <span class="meta">
          {describeSource(s.source)} · {describeSpawns(s.source, s.spawns, s.perHour)}{s.source.kind === "fish" ? ` · ${formatPercent(s.catches)} catch` : ""}
        </span>
      </span>
      <Money copper={s.copperPerAction} />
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
  .links {
    display: flex;
    align-items: center;
    gap: 0.3rem;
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
