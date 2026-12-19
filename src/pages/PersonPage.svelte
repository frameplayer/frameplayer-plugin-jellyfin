<script lang="ts">
  // A person: the films and series of the viewer's libraries they are in.
  import { t } from '@frameplayer/plugin';
  import { Kept } from '../components/BrowseKept.svelte';
  import { cardOf, seenOf } from '../lib/items';
  import { list } from '../state/library';
  import type { Page, PageProps } from '../state/nav.svelte';
  import { jf } from '../state/session.svelte';

  let { place, nav, memo, page }: PageProps & { page: Extract<Page, { kind: 'person' }> } = $props();

  // svelte-ignore state_referenced_locally
  const kept = new Kept(memo, 'items', async () => (await list({ personId: page.id, kinds: 'Movie,Series', limit: 100 })).items);
  // svelte-ignore state_referenced_locally
  kept.attach(place);
  const items = $derived(kept.data);

  // The page's own name stands on the page; over it, whose page this is.
  $effect(() => place.title(t('section.library')));
</script>

<fp-detail title={page.name} back={t('back')} onback={nav.back}>
  {#if !items}
    {#if kept.failed}
      <fp-message kind="error" title={t('error.unreachable_title')} text={t('error.unreachable')}>
        <fp-button icon="refresh" onpress={kept.load}>{t('again')}</fp-button>
      </fp-message>
    {:else}
      <fp-spinner label={t('loading')} />
    {/if}
  {:else if !items.length}
    <fp-message icon="people" title={t('person.empty_title')} />
  {:else}
    <fp-grid label={page.name}>
      {#each items as item (item.Id)}
        <fp-card {...cardOf(jf.api!, item, 'poster')} onpress={() => nav.go({ kind: 'item', id: item.Id, seen: seenOf(jf.api!, item) })} />
      {/each}
    </fp-grid>
  {/if}
</fp-detail>
