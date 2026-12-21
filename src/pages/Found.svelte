<script lang="ts">
  // What the server found for the words typed into the player's search field: people, then titles.
  import { t } from '@frameplayer/plugin';
  import { Kept } from '../components/BrowseKept.svelte';
  import { chosen, menuOf } from '../components/CardMenu';
  import { cardOf, seenOf, portrait } from '../lib/items';
  import { search } from '../state/library';
  import type { PageProps } from '../state/nav.svelte';
  import { jf } from '../state/session.svelte';

  let { place, nav, memo, query }: PageProps & { query: string } = $props();

  // The page is made anew for other words, and its keep with it; the words are kept beside the answer all the same.
  // svelte-ignore state_referenced_locally
  if (memo.query !== query) {
    // svelte-ignore state_referenced_locally
    delete memo.result;
    // svelte-ignore state_referenced_locally
    memo.query = query;
  }
  // svelte-ignore state_referenced_locally
  const kept = new Kept(memo, 'result', () => search(query));
  // Coming back from a title does not search again, unless a mark was set meanwhile, there or in a card's menu.
  // svelte-ignore state_referenced_locally
  kept.attach(place);
  const result = $derived(kept.data);

  $effect(() => place.title(t('search.title', { query })));
</script>

{#if !result}
  {#if kept.failed}
    <fp-message kind="error" title={t('error.unreachable_title')} text={t('error.unreachable')}>
      <fp-button icon="refresh" onpress={kept.again}>{t('again')}</fp-button>
    </fp-message>
  {:else}
    <fp-spinner label={t('loading')} />
  {/if}
{:else if !result.items.length && !result.people.length}
  <fp-message icon="search" title={t('search.empty_title')} text={t('search.empty', { query })} />
{:else}
  <fp-stack gap="l">
    {#if result.people.length}
      <fp-shelf title={t('search.people')} shape="square">
        {#each result.people as person (person.Id)}
          <fp-card
            id={person.Id}
            title={person.Name ?? ''}
            image={portrait(jf.api!, { Id: person.Id, PrimaryImageTag: person.ImageTags?.Primary })}
            onpress={() => nav.go({ kind: 'person', id: person.Id, name: person.Name ?? '' })}
          />
        {/each}
      </fp-shelf>
    {/if}
    {#if result.items.length}
      <fp-grid label={t('search.titles')}>
        {#each result.items as item (item.Id)}
          <fp-card {...cardOf(jf.api!, item, 'poster')} menu={menuOf(item)} onmenu={(e) => chosen(item, e.id)} onpress={() => nav.go({ kind: 'item', id: item.Id, seen: seenOf(jf.api!, item) })} />
        {/each}
      </fp-grid>
    {/if}
  </fp-stack>
{/if}
