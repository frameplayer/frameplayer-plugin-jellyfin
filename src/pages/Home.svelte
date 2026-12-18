<script lang="ts">
  // The first tab: what is under way, what is next, and the newest of each library.
  import { t } from '@frameplayer/plugin';
  import { Kept } from '../components/BrowseKept.svelte';
  import { cardOf, seenOf } from '../lib/items';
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
  const empty = $derived(!!data && !data.resume.length && !data.nextUp.length && !data.latest.length);

  $effect(() => place.title(jf.account?.serverName || t('manifest.name')));
</script>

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
          <fp-card {...cardOf(jf.api!, item, 'continued')} onpress={() => playOrSay(item.Id)} />
        {/each}
      </fp-shelf>
    {/if}
    {#if data.nextUp.length}
      <fp-shelf title={t('home.next_up')} shape="wide">
        {#each data.nextUp as item (item.Id)}
          <fp-card {...cardOf(jf.api!, item, 'continued')} onpress={() => playOrSay(item.Id)} />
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
