<script lang="ts">
  // The first tab: what is under way, what is next, and the newest of each library.
  import { app, t } from '@frameplayer/plugin';
  import { Kept } from '../components/BrowseKept.svelte';
  import type { Item } from '../jellyfin/types';
  import { cardOf, seenOf } from '../lib/items';
  import { playerSince } from '../lib/util';
  import { home } from '../state/library';
  import type { PageProps } from '../state/nav.svelte';
  import { playOrSay } from '../state/playing';
  import { jf } from '../state/session.svelte';

  let { place, nav, memo }: PageProps = $props();

  // svelte-ignore state_referenced_locally
  const kept = new Kept(memo, 'data', home);
  // svelte-ignore state_referenced_locally
  kept.attach(place);
  const data = $derived(kept.data);
  const playsFromCard = playerSince(app.version, 104);
  const empty = $derived(!!data && !data.resume.length && !data.nextUp.length && !data.latest.length);

  $effect(() => place.title(jf.account?.serverName || t('section.library')));
</script>

<!-- A card of what goes on: it opens the title's page, and the button on its picture plays it. A player before
     2.0.0-beta.104 draws no such button, so there the card itself plays. -->
{#snippet going(item: Item)}
  {#if playsFromCard}
    <fp-card {...cardOf(jf.api!, item, 'continued')} onpress={() => nav.go({ kind: 'item', id: item.Id, seen: seenOf(jf.api!, item) })} onplay={() => playOrSay(item.Id)} />
  {:else}
    <fp-card {...cardOf(jf.api!, item, 'continued')} onpress={() => playOrSay(item.Id)} />
  {/if}
{/snippet}

{#if !data}
  {#if kept.failed}
    <fp-message kind="error" title={t('error.unreachable_title')} text={t('error.unreachable')}>
      <fp-button icon="refresh" onpress={kept.load}>{t('again')}</fp-button>
    </fp-message>
  {:else}
    <fp-spinner label={t('loading')} />
  {/if}
{:else if empty}
  <fp-message icon="film" title={t('home.empty_title')} text={t('home.empty')} />
{:else}
  <fp-stack gap="l">
    {#if data.resume.length}
      <fp-shelf title={t('home.continue')} shape="wide">
        {#each data.resume as item (item.Id)}
          {@render going(item)}
        {/each}
      </fp-shelf>
    {/if}
    {#if data.nextUp.length}
      <fp-shelf title={t('home.next_up')} shape="wide">
        {#each data.nextUp as item (item.Id)}
          {@render going(item)}
        {/each}
      </fp-shelf>
    {/if}
    {#each data.latest as row (row.library.Id)}
      {@const library = row.library}
      <fp-shelf
        title={t('home.latest', { name: library.Name ?? '' })}
        more={t('all')}
        onmore={() => nav.go({ kind: 'library', id: library.Id, name: library.Name ?? '', collectionType: library.CollectionType, newest: true })}
      >
        {#each row.items as item (item.Id)}
          <fp-card {...cardOf(jf.api!, item, 'poster')} onpress={() => nav.go({ kind: 'item', id: item.Id, seen: seenOf(jf.api!, item) })} />
        {/each}
      </fp-shelf>
    {/each}
  </fp-stack>
{/if}
