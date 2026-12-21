<script lang="ts">
  // One library, or a plain folder, as a grid read a page at a time: sorted and filtered as the viewer set it,
  // which is remembered for the library.
  import { t } from '@frameplayer/plugin';
  import { untrack } from 'svelte';
  import { chosen, menuOf } from '../components/CardMenu';
  import type { SortBy } from '../jellyfin/api';
  import type { Item } from '../jellyfin/types';
  import { cardOf, seenOf } from '../lib/items';
  import { changed, genres, kindsOf, list } from '../state/library';
  import type { Page, PageProps } from '../state/nav.svelte';
  import { DEFAULT_VIEW, prefs, type LibraryView } from '../state/prefs.svelte';
  import { jf } from '../state/session.svelte';

  let { place, nav, memo, page }: PageProps & { page: Extract<Page, { kind: 'library' }> } = $props();

  const PAGE = 60;
  /** The most cards read again in one question when a mark moved; of a longer list, the changed ones alone. */
  const AGAIN = 300;
  /** The order as a drawing: an arrow the way it runs, and bars that grow or shrink down the list. */
  const ASCENDING = 'M6 19V5M3 8l3-3 3 3M11 6h3M11 12h6M11 18h9';
  const DESCENDING = 'M6 5v14M3 16l3 3 3-3M11 6h9M11 12h6M11 18h3';

  /** What is kept for the way back. Under a name of its own: a folder's page shares its keep with the title page that drew it. */
  interface Keep {
    view: LibraryView;
    items: Item[];
    total: number;
    /** How many the server was asked for so far: the next page starts here. Not the number of cards, see `load`. */
    read: number;
    ended: boolean;
    /** Moves on when the cards were read again in place, so that the grid asks for the next page once more. */
    turn: number;
    revision: number;
    genres?: string[];
  }

  // svelte-ignore state_referenced_locally
  const kinds = kindsOf({ CollectionType: page.collectionType });
  /** Films, series, music videos: something with genres and marks. A folder and a library of collections have only an order. */
  const filtered = kinds !== '' && kinds !== 'BoxSet';
  /** No length for collections, which the server gives none, nor for series, whose length is that of one episode. */
  const SORTS: readonly SortBy[] = [
    'SortName', 'DateCreated', 'PremiereDate', 'CommunityRating',
    ...(kinds === 'BoxSet' || kinds === 'Series' ? [] : ['Runtime' as const]),
    'DatePlayed', 'Random',
  ];

  function firstView(): LibraryView {
    const saved = prefs.view(page.id);
    const view: LibraryView = page.newest ? { ...DEFAULT_VIEW, sortBy: 'DateCreated', descending: true } : saved;
    if (!SORTS.includes(view.sortBy)) Object.assign(view, { sortBy: 'SortName', descending: false });
    return filtered ? view : { ...view, unplayed: false, favorite: false, genre: '' };
  }

  // svelte-ignore state_referenced_locally
  const keep: Partial<Keep> = (memo.grid ??= {});
  let view = $state.raw<LibraryView>(keep.view ?? firstView());
  let items = $state.raw<Item[]>(keep.items ?? []);
  let total = $state(keep.total ?? 0);
  let read = $state(keep.read ?? 0);
  let ended = $state(keep.ended ?? false);
  let turn = $state(keep.turn ?? 0);
  /** The first page of this view was answered: an empty grid is an answer, not a wait. */
  let answered = $state(keep.items !== undefined);
  let loading = $state(false);
  let failed = $state(false);
  let genreList = $state.raw<string[]>(keep.genres ?? []);
  /** Each question has a number: an answer for an earlier view never lands in a newer list. */
  let asked = 0;
  let revision = keep.revision ?? jf.revision;

  const filtering = $derived(view.unplayed || view.favorite || !!view.genre);
  /** What was read so far, for the grid: the view is in it, since one grid shows one view after another. */
  const cursor = $derived(ended ? undefined : [view.sortBy, view.descending, view.unplayed, view.favorite, view.genre, read, turn].join('|'));
  const genreChoices = $derived([
    { value: '', label: t('library.all_genres') },
    ...[...new Set([...genreList, ...(view.genre ? [view.genre] : [])])].map((g) => ({ value: g, label: g })),
  ]);

  $effect(() => {
    Object.assign(keep, { view, items: answered ? items : undefined, total, read, ended, turn, genres: genreList.length ? genreList : undefined });
  });

  const ask = (start: number, limit: number) =>
    list({ parentId: page.id, kinds, start, limit, ...(kinds === '' && { recursive: false }), ...view, genre: view.genre || undefined });

  /** The next page, or with `fresh` the first one of the view as it is now. */
  async function load(fresh = false): Promise<void> {
    if (loading && !fresh) return;
    const mine = ++asked;
    const start = fresh ? 0 : read;
    const at = jf.revision;
    if (fresh) {
      placed++;
      items = [];
      read = 0;
      ended = false;
      answered = false;
    }
    loading = true;
    failed = false;
    try {
      const part = await ask(start, PAGE);
      if (mine !== asked) return;
      // A random order is dealt anew for each page, so a title may come twice: a card stands once.
      const seen = new Set(items.map((i) => i.Id));
      items = [...items, ...part.items.filter((i) => !seen.has(i.Id) && !!seen.add(i.Id))];
      read = start + part.items.length;
      total = part.total;
      ended = !part.items.length || read >= part.total;
      answered = true;
      if (fresh) keep.revision = revision = at;
    } catch {
      if (mine === asked) failed = true;
    } finally {
      if (mine === asked) loading = false;
    }
    // A mark was set while the first cards were asked for: the answer may be from before it.
    if (fresh && mine === asked && answered && revision !== jf.revision) void again();
    // The same of a next page, whose cards `inPlace` may have looked for before they were here.
    if (!fresh && at !== jf.revision) {
      revision = Math.min(revision, at);
      void inPlace();
    }
  }

  /** A mark moved (a film ended, a favourite was set): the cards on screen are read again, and change where they stand. */
  async function again(): Promise<void> {
    const now = jf.revision;
    if (loading || view.sortBy === 'Random' || read > AGAIN) return inPlace();
    const mine = ++asked;
    try {
      const part = await ask(0, Math.max(read, PAGE));
      // The viewer scrolled on meanwhile: the next page is being read, and these cards stay.
      if (mine !== asked) return inPlace();
      placed++;
      items = part.items;
      read = part.items.length;
      total = part.total;
      ended = !part.items.length || read >= part.total;
      turn++;
      keep.revision = revision = now;
    } catch {
      // The cards stay as they were.
    }
  }

  /** The newest question about the cards that changed, which asks for all since the last answer; a whole reading ends it. */
  let placed = 0;
  /** The cards of what changed, and no others, are read again where they stand: the rest of the list keeps its order. One that the filters no longer pass goes. */
  async function inPlace(): Promise<void> {
    const now = jf.revision;
    const mine = ++placed;
    try {
      const put = await changed(items, revision);
      if (mine !== placed) return;
      if (put) {
        const left = put(items).filter((i) => !(view.unplayed && i.UserData?.Played) && !(view.favorite && i.UserData?.IsFavorite === false));
        // The server's list is shorter by them too: the next page starts that much earlier.
        const gone = items.length - left.length;
        items = left;
        read -= gone;
        total -= gone;
      }
      keep.revision = revision = Math.max(revision, now);
    } catch {
      // The cards stay as they were.
    }
  }

  function change(patch: Partial<LibraryView>): void {
    view = { ...view, ...patch };
    prefs.setView(page.id, view);
    void load(true);
  }
  /** Another order: names run from A and lengths from the shortest, everything else from the newest and the best. */
  const sortBy = (sort: SortBy) => change({ sortBy: sort, descending: sort !== 'SortName' && sort !== 'Runtime' && sort !== 'Random' });

  // The page's own name stands on the page; over it, whose page this is.
  $effect(() => place.title(t('section.library')));
  $effect(() => {
    place.busy(loading);
    return () => place.busy(false);
  });
  $effect(() => {
    void jf.revision;
    untrack(() => {
      if (!answered) {
        if (!loading) void load(true);
      } else if (revision !== jf.revision) void again();
    });
  });
  if (filtered && !keep.genres) {
    // svelte-ignore state_referenced_locally
    void genres(page.id)
      .then((names) => (genreList = names))
      .catch(() => {});
  }
</script>

<fp-detail title={page.name} back={t('back')} onback={nav.back}>
  <fp-row align="center">
    <fp-select
      label={t('library.sort')}
      hidelabel
      value={view.sortBy}
      choices={[
        { value: 'SortName', label: t('library.by_name') },
        { value: 'DateCreated', label: t('library.by_added') },
        { value: 'PremiereDate', label: t('library.by_released') },
        { value: 'CommunityRating', label: t('library.by_rating') },
        ...(SORTS.includes('Runtime') ? [{ value: 'Runtime', label: t('library.by_runtime') }] : []),
        { value: 'DatePlayed', label: t('library.by_played') },
        { value: 'Random', label: t('library.by_random') },
      ]}
      onchange={(e) => sortBy(e.value as SortBy)}
    />
    <fp-button
      kind="quiet"
      glyph={view.descending ? DESCENDING : ASCENDING}
      label={view.descending ? t('library.descending') : t('library.ascending')}
      disabled={view.sortBy === 'Random'}
      onpress={() => change({ descending: !view.descending })}
    />
    {#if filtered}
      {#if genreList.length || view.genre}
        <fp-select label={t('library.genre')} hidelabel value={view.genre} choices={genreChoices} onchange={(e) => change({ genre: e.value })} />
      {/if}
      <fp-switch label={t('library.unwatched')} checked={view.unplayed} onchange={(e) => change({ unplayed: e.checked })} />
      <fp-switch label={t('library.favorites')} checked={view.favorite} onchange={(e) => change({ favorite: e.checked })} />
    {/if}
  </fp-row>

  {#if failed && !items.length}
    <fp-message kind="error" title={t('error.unreachable_title')} text={t('error.unreachable')}>
      <fp-button icon="refresh" onpress={() => load(true)}>{t('again')}</fp-button>
    </fp-message>
  {:else if answered && !items.length && filtering}
    <fp-message icon="search" title={t('library.no_match_title')} text={t('library.no_match')}>
      <fp-button onpress={() => change({ unplayed: false, favorite: false, genre: '' })}>{t('library.clear')}</fp-button>
    </fp-message>
  {:else if answered && !items.length}
    <fp-message icon="folder" title={t('library.empty_title')} />
  {:else}
    <fp-grid label={page.name} busy={loading} page={cursor} onend={() => !loading && !ended && load()}>
      {#each items as item (item.Id)}
        <fp-card {...cardOf(jf.api!, item, 'poster')} menu={menuOf(item)} onmenu={(e) => chosen(item, e.id)} onpress={() => nav.go({ kind: 'item', id: item.Id, seen: seenOf(jf.api!, item) })} />
      {/each}
    </fp-grid>
    {#if failed}
      <fp-row justify="center">
        <fp-button icon="refresh" onpress={() => load()}>{t('again')}</fp-button>
      </fp-row>
    {/if}
  {/if}
</fp-detail>
