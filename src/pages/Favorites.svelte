<script lang="ts">
  // The third tab: the films, series and episodes the viewer marked as favourites.
  import { t } from '@frameplayer/plugin';
  import { Kept } from '../components/BrowseKept.svelte';
  import { chosen, menuOf } from '../components/CardMenu';
  import { cardOf, seenOf } from '../lib/items';
  import { favorites } from '../state/library';
  import type { PageProps } from '../state/nav.svelte';
  import { jf } from '../state/session.svelte';

  let { place, nav, memo }: PageProps = $props();

  // svelte-ignore state_referenced_locally
  const kept = new Kept(memo, 'data', favorites);
  // svelte-ignore state_referenced_locally
  kept.attach(place, true, true);
  const data = $derived(kept.data);
  const empty = $derived(!!data && !data.movies.length && !data.series.length && !data.episodes.length);

  $effect(() => place.title(jf.account?.serverName || t('section.library')));
</script>

{#if !data}
  {#if kept.failed}
    <fp-message kind="error" title={t('error.unreachable_title')} text={t('error.unreachable')}>
      <fp-button icon="refresh" onpress={kept.again}>{t('again')}</fp-button>
    </fp-message>
  {:else}
    <fp-spinner label={t('loading')} />
  {/if}
{:else if empty}
  <fp-message icon="pin" title={t('favorites.empty_title')} text={t('favorites.empty')} />
{:else}
  <fp-stack gap="l">
    {#if data.movies.length}
      <fp-shelf title={t('favorites.movies')}>
        {#each data.movies as item (item.Id)}
          <fp-card {...cardOf(jf.api!, item, 'poster')} menu={menuOf(item)} onmenu={(e) => chosen(item, e.id)} onpress={() => nav.go({ kind: 'item', id: item.Id, seen: seenOf(jf.api!, item) })} />
        {/each}
      </fp-shelf>
    {/if}
    {#if data.series.length}
      <fp-shelf title={t('favorites.series')}>
        {#each data.series as item (item.Id)}
          <fp-card {...cardOf(jf.api!, item, 'poster')} menu={menuOf(item)} onmenu={(e) => chosen(item, e.id)} onpress={() => nav.go({ kind: 'item', id: item.Id, seen: seenOf(jf.api!, item) })} />
        {/each}
      </fp-shelf>
    {/if}
    {#if data.episodes.length}
      <fp-shelf title={t('favorites.episodes')} shape="wide">
        {#each data.episodes as item (item.Id)}
          <fp-card {...cardOf(jf.api!, item, 'wide')} menu={menuOf(item)} onmenu={(e) => chosen(item, e.id)} onpress={() => nav.go({ kind: 'item', id: item.Id, seen: seenOf(jf.api!, item) })} />
        {/each}
      </fp-shelf>
    {/if}
  </fp-stack>
{/if}
