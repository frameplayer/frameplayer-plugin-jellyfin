<script lang="ts">
  // A person: who they are, as the server knows them (as its web client shows), and the films and series of the
  // viewer's libraries they are in.
  import { app, t } from '@frameplayer/plugin';
  import { Kept } from '../components/BrowseKept.svelte';
  import type { Item } from '../jellyfin/types';
  import { cardOf, picture, seenOf } from '../lib/items';
  import { list, person } from '../state/library';
  import type { Page, PageProps } from '../state/nav.svelte';
  import { jf } from '../state/session.svelte';

  let { place, nav, memo, page }: PageProps & { page: Extract<Page, { kind: 'person' }> } = $props();

  // svelte-ignore state_referenced_locally
  // Who they are is asked beside the list; a server that has nothing of them, or does not answer, leaves the page as it
  // was: their name over what they are in.
  // svelte-ignore state_referenced_locally
  const kept = new Kept(memo, 'person', async () => {
    const [found, who] = await Promise.all([list({ personId: page.id, kinds: 'Movie,Series', limit: 100 }), person(page.id).catch(() => null)]);
    return { items: found.items, who };
  });
  // svelte-ignore state_referenced_locally
  kept.attach(place);
  const items = $derived(kept.data?.items);
  /** What they are in, by kind under a heading of its own, as the server's web client lists them. */
  const groups = $derived.by(() => {
    if (!items) return [];
    const of = (type: string) => items.filter((item) => item.Type === type);
    return [
      { key: 'movies', title: t('person.movies'), items: of('Movie') },
      { key: 'series', title: t('person.series'), items: of('Series') },
    ].filter((group) => group.items.length);
  });
  const who = $derived<Item | null>(kept.data?.who ?? null);

  /**
   * A date the server keeps, in the viewer's language and on their clock, as the server's web client reads it: the
   * server writes a birthday as the midnight of the day where it stands, which in UTC can be the evening before.
   */
  const day = (iso: string | undefined) => {
    const at = iso ? new Date(iso) : null;
    return at && !Number.isNaN(at.getTime()) ? at.toLocaleDateString(app.locale, { year: 'numeric', month: 'long', day: 'numeric' }) : '';
  };
  /** Born, where, died: what the server knows, in that order. */
  const life = $derived.by(() => {
    if (!who) return undefined;
    const out: string[] = [];
    const born = day(who.PremiereDate);
    if (born) out.push(t('person.born', { date: born }));
    const place = who.ProductionLocations?.[0]?.trim();
    if (place) out.push(place);
    const died = day(who.EndDate);
    if (died) out.push(t('person.died', { date: died }));
    return out.length ? out : undefined;
  });

  // The page's own name stands on the page; over it, whose page this is.
  $effect(() => place.title(t('section.library')));
</script>

<fp-detail
  title={page.name}
  facts={life}
  text={who?.Overview?.trim() || undefined}
  image={who?.ImageTags?.Primary ? picture(jf.api!, who) : undefined}
  back={t('back')}
  onback={nav.back}
>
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
    {#each groups as group (group.key)}
      <fp-heading level={3}>{group.title}</fp-heading>
      <fp-grid label={group.title}>
        {#each group.items as item (item.Id)}
          <fp-card {...cardOf(jf.api!, item, 'poster')} onpress={() => nav.go({ kind: 'item', id: item.Id, seen: seenOf(jf.api!, item) })} />
        {/each}
      </fp-grid>
    {/each}
  {/if}
</fp-detail>
