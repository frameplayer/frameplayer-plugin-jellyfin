<script lang="ts">
  // "More like this": titles the server finds alike, asked once and kept in the page's memo; of one whose mark moved
  // since, the card alone is read again. Nothing while empty.
  import { t } from '@frameplayer/plugin';
  import { untrack } from 'svelte';
  import type { Item } from '../jellyfin/types';
  import { chosen, menuOf } from './CardMenu';
  import { cardOf, seenOf } from '../lib/items';
  import { changed, similar } from '../state/library';
  import type { Memo, Nav } from '../state/nav.svelte';
  import { jf } from '../state/session.svelte';

  let { id, nav, memo }: { id: string; nav: Nav; memo: Memo } = $props();
  // The page's keep is one object for as long as the page is shown.
  const kept = untrack(() => memo);

  const api = $derived(jf.api!);
  let items = $state.raw<Item[]>(kept.similar ?? []);

  function ask() {
    if (kept.similar) return;
    const at = jf.revision;
    similar(id).then(
      (found) => {
        kept.similar = found;
        kept.similarAt = at;
        items = found;
      },
      () => {},
    );
  }
  ask();

  /** The newest question about the cards that changed: it asks for all since the last answer. */
  let asked = 0;
  $effect(() => {
    const now = jf.revision;
    // Its cards are asked about once they are there: a mark may be set while they are asked for.
    void items;
    untrack(() => {
      if (!kept.similar || kept.similarAt === now) return;
      const mine = ++asked;
      changed(items, kept.similarAt).then(
        (put) => {
          if (mine !== asked) return;
          kept.similarAt = now;
          if (put) kept.similar = items = put(items);
        },
        () => {},
      );
    });
  });
</script>

{#if items.length}
  <fp-shelf title={t('title.similar')}>
    {#each items as other (other.Id)}
      <fp-card {...cardOf(api, other)} menu={menuOf(other)} onmenu={(e) => chosen(other, e.id)} onpress={() => nav.go({ kind: 'item', id: other.Id, seen: seenOf(api, other) })} />
    {/each}
  </fp-shelf>
{/if}
