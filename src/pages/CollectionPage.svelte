<script lang="ts">
  // A collection (a BoxSet): what it is, and the titles it holds as a grid of posters.
  import { t } from '@frameplayer/plugin';
  import { onDestroy, untrack } from 'svelte';
  import { chosen, menuOf } from '../components/CardMenu';
  import type { Item } from '../jellyfin/types';
  import { backdrop, cardOf, seenOf, facts, overview, picture, secondName } from '../lib/items';
  import { collection } from '../state/library';
  import type { PageProps } from '../state/nav.svelte';
  import { jf } from '../state/session.svelte';

  let { place, nav, memo, item }: PageProps & { item: Item } = $props();
  // The page's keep is one object for as long as the page is shown.
  const kept = untrack(() => memo);

  const api = $derived(jf.api!);
  let items = $state.raw<Item[] | null>(kept.collection ?? null);
  let failed = $state(false);
  let loading = $state(false);
  let gone = false;
  let asked = 0;

  async function load() {
    const mine = ++asked;
    const at = jf.revision;
    failed = false;
    loading = true;
    try {
      const answer = await collection(item.Id);
      if (gone || mine !== asked) return;
      kept.collection = answer;
      kept.collectionAt = at;
      items = answer;
    } catch {
      if (gone || mine !== asked) return;
      // What was read stays on screen; only a collection never read says so.
      if (!items) failed = true;
    } finally {
      if (mine === asked) loading = false;
    }
  }

  // Once, and again when a title of it may have been watched since: the ticks on its cards.
  $effect(() => {
    const now = jf.revision;
    untrack(() => {
      if (!items || kept.collectionAt !== now) void load();
    });
  });
  // The page's own name stands on the page; over it, whose page this is.
  $effect(() => place.title(t('section.library')));
  onDestroy(() => {
    gone = true;
  });
</script>

<fp-detail
  title={item.Name ?? ''}
  subtitle={secondName(item)}
  facts={facts(item)}
  text={overview(item)}
  image={picture(api, item)}
  backdrop={backdrop(api, item)}
  back={t('back')}
  onback={nav.back}
>
  {#if failed}
    <fp-message kind="error" title={t('error.unreachable_title')} text={t('error.unreachable')}>
      <fp-button icon="refresh" onpress={load}>{t('again')}</fp-button>
    </fp-message>
  {:else if items && !items.length}
    <fp-message title={t('collection.empty')} icon="film" />
  {:else}
    <fp-grid label={t('collection.titles')} busy={!items && loading}>
      {#each items ?? [] as one (one.Id)}
        <fp-card {...cardOf(api, one)} menu={menuOf(one)} onmenu={(e) => chosen(one, e.id)} onpress={() => nav.go({ kind: 'item', id: one.Id, seen: seenOf(api, one) })} />
      {/each}
    </fp-grid>
  {/if}
</fp-detail>
