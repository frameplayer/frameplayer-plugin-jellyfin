<script lang="ts">
  // "Cast": the people of a title as a shelf of portraits, each a way to that person's page.
  import { t } from '@frameplayer/plugin';
  import type { Item, Person } from '../jellyfin/types';
  import { cast, portrait } from '../lib/items';
  import type { Nav } from '../state/nav.svelte';
  import { jf } from '../state/session.svelte';

  let { item, nav }: { item: Item; nav: Nav } = $props();

  const api = $derived(jf.api!);

  /** What a person without a part did. */
  function job(person: Person): string | undefined {
    switch (person.Type) {
      case 'Actor': return t('title.actor');
      case 'GuestStar': return t('title.guest');
      case 'Director': return t('title.director');
      case 'Writer': return t('title.writer');
      default: return undefined;
    }
  }

  /** Each person once, though they directed it and played in it: a card's `id` is no other card's. */
  const people = $derived.by(() => {
    const seen = new Set<string>();
    return cast(item).filter((p) => p.Id && !seen.has(p.Id) && !!seen.add(p.Id));
  });
</script>

{#if people.length}
  <fp-shelf title={t('title.cast')} shape="poster">
    {#each people as person (person.Id)}
      <fp-card
        id={person.Id}
        title={person.Name ?? ''}
        subtitle={person.Role || job(person)}
        image={portrait(api, person)}
        onpress={() => nav.go({ kind: 'person', id: person.Id, name: person.Name ?? '' })}
      />
    {/each}
  </fp-shelf>
{/if}
