<script lang="ts">
  // A person: who they are, as the server knows them (as its web client shows), and the films and series of the
  // viewer's libraries they are in.
  import { app, t } from '@frameplayer/plugin';
  import { untrack } from 'svelte';
  import { Kept } from '../components/BrowseKept.svelte';
  import { chosen, menuOf } from '../components/CardMenu';
  import type { Item } from '../jellyfin/types';
  import { cardOf, picture, seenOf } from '../lib/items';
  import { list, person } from '../state/library';
  import type { Page, PageProps } from '../state/nav.svelte';
  import { jf } from '../state/session.svelte';

  let { place, nav, memo, page }: PageProps & { page: Extract<Page, { kind: 'person' }> } = $props();

  // svelte-ignore state_referenced_locally
  const kept = new Kept(memo, 'items', async () => (await list({ personId: page.id, kinds: 'Movie,Series', limit: 100 })).items);
  // svelte-ignore state_referenced_locally
  kept.attach(place);
  const items = $derived(kept.data);
  /** What they are in, by kind under a heading of its own, as the server's web client lists them. */
  const groups = $derived.by(() => {
    if (!items) return [];
    const of = (type: string) => items.filter((item) => item.Type === type);
    return [
      { key: 'movies', title: t('person.movies'), items: of('Movie') },
      { key: 'series', title: t('person.series'), items: of('Series') },
    ].filter((group) => group.items.length);
  });
  // Who they are, asked on its own: what they are in is drawn without waiting for it. Kept once answered; a server that
  // has nothing of them, or does not answer, leaves their name over what they are in, and is asked again next time.
  let who = $state.raw<Item | null>(untrack(() => (memo.who as Item | undefined) ?? null));
  $effect(() => {
    if (who) return;
    let gone = false;
    person(page.id).then(
      (found) => {
        if (gone) return;
        memo.who = found;
        who = found;
      },
      () => {},
    );
    return () => {
      gone = true;
    };
  });

  /**
   * A date the server keeps, in the viewer's language. A birthday is a day, not a moment: the server writes it as
   * that day's midnight in UTC, and it is read in UTC, or a viewer west of Greenwich would see the day before.
   */
  const day = (iso: string | undefined) => {
    const at = iso ? new Date(iso) : null;
    return at && !Number.isNaN(at.getTime()) ? at.toLocaleDateString(app.locale, { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' }) : '';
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
        <fp-button icon="refresh" onpress={kept.again}>{t('again')}</fp-button>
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
          <fp-card {...cardOf(jf.api!, item, 'poster')} menu={menuOf(item)} onmenu={(e) => chosen(item, e.id)} onpress={() => nav.go({ kind: 'item', id: item.Id, seen: seenOf(jf.api!, item) })} />
        {/each}
      </fp-grid>
    {/each}
  {/if}
</fp-detail>
