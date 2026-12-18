<script lang="ts">
  // Whatever a card opens: asks the server what it is and draws a title, a series, a collection or a folder.
  import { t } from '@frameplayer/plugin';
  import { onDestroy, untrack } from 'svelte';
  import type { Item } from '../jellyfin/types';
  import { isPlayable } from '../lib/items';
  import { item as ask } from '../state/library';
  import type { PageProps } from '../state/nav.svelte';
  import { jf } from '../state/session.svelte';
  import CollectionPage from './CollectionPage.svelte';
  import LibraryPage from './LibraryPage.svelte';
  import SeriesPage from './SeriesPage.svelte';
  import TitlePage from './TitlePage.svelte';

  let { place, nav, memo, id }: PageProps & { id: string } = $props();
  // The page's keep is one object for as long as the page is shown.
  const kept = untrack(() => memo);

  // Kept in the memo, so that coming back to the page draws it at once.
  let item = $state.raw<Item | null>(kept.item ?? null);
  let failed = $state(false);
  let waiting = false;
  let gone = false;
  /** The newest question: an older answer is not drawn over a newer one. */
  let asked = 0;

  /** A series' page asks for the series itself; a season is only the way to it. */
  const own = (it: Item | null) => it?.Type === 'Series' || (it?.Type === 'Season' && !!it.SeriesId);

  async function load() {
    const mine = ++asked;
    const at = jf.revision;
    failed = false;
    // What is shown stays while it is asked again: no spinner over it.
    if (!item) {
      waiting = true;
      place.busy(true);
    }
    try {
      const answer = await ask(id);
      if (gone || mine !== asked) return;
      kept.item = answer;
      kept.itemAt = at;
      item = answer;
    } catch {
      if (gone || mine !== asked) return;
      if (!item) failed = true;
    } finally {
      if (!gone && mine === asked && waiting) {
        waiting = false;
        place.busy(false);
      }
    }
  }

  // The first time, and each time what the server knows of the viewer changed: a film ended, a mark was set.
  $effect(() => {
    const now = jf.revision;
    untrack(() => {
      if (!item || (kept.itemAt !== now && !own(item))) void load();
    });
  });

  onDestroy(() => {
    gone = true;
    if (waiting) place.busy(false);
  });
</script>

{#if item}
  {#if item.Type === 'Series'}
    <SeriesPage {place} {nav} {memo} id={item.Id} />
  {:else if item.Type === 'Season' && item.SeriesId}
    <SeriesPage {place} {nav} {memo} id={item.SeriesId} season={item.Id} />
  {:else if item.Type === 'BoxSet'}
    <CollectionPage {place} {nav} {memo} {item} />
  {:else if isPlayable(item)}
    <TitlePage {place} {nav} {memo} {item} />
  {:else}
    <LibraryPage {place} {nav} {memo} page={{ kind: 'library', id: item.Id, name: item.Name ?? '' }} />
  {/if}
{:else if failed}
  <fp-message kind="error" title={t('error.unreachable_title')} text={t('error.unreachable')}>
    <fp-row gap="s">
      <fp-button icon="refresh" onpress={load}>{t('again')}</fp-button>
      <fp-button kind="quiet" icon="back" onpress={nav.back}>{t('back')}</fp-button>
    </fp-row>
  </fp-message>
{:else}
  <fp-spinner label={t('loading')} />
{/if}
