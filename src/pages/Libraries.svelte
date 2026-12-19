<script lang="ts">
  // The second tab: the server's libraries, each the way into its own grid.
  import { t } from '@frameplayer/plugin';
  import { Kept } from '../components/BrowseKept.svelte';
  import { picture } from '../lib/items';
  import { libraries } from '../state/library';
  import type { PageProps } from '../state/nav.svelte';
  import { jf } from '../state/session.svelte';

  let { place, nav, memo }: PageProps = $props();

  // svelte-ignore state_referenced_locally
  const kept = new Kept(memo, 'items', libraries);
  // The libraries do not change with what was watched: asked once.
  // svelte-ignore state_referenced_locally
  kept.attach(place, false);
  const items = $derived(kept.data);

  $effect(() => place.title(jf.account?.serverName || t('section.library')));
</script>

{#if !items}
  {#if kept.failed}
    <fp-message kind="error" title={t('error.unreachable_title')} text={t('error.unreachable')}>
      <fp-button icon="refresh" onpress={kept.load}>{t('again')}</fp-button>
    </fp-message>
  {:else}
    <fp-spinner label={t('loading')} />
  {/if}
{:else if !items.length}
  <fp-message icon="folder" title={t('libraries.empty_title')} text={t('libraries.empty')} />
{:else}
  <fp-grid label={t('tab.libraries')} shape="wide">
    {#each items as library (library.Id)}
      <fp-card
        id={library.Id}
        title={library.Name ?? ''}
        image={picture(jf.api!, library, true)}
        onpress={() => nav.go({ kind: 'library', id: library.Id, name: library.Name ?? '', collectionType: library.CollectionType })}
      />
    {/each}
  </fp-grid>
{/if}
