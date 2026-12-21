// What the pages ask of the server: each answer already in the shape a page draws.
//
// Every function throws when the server did not answer; one that the server refused for the sign-in has already
// signed the viewer out (`jf.ask`), and the section shows the sign-in page by itself.

import type { Listing } from '../jellyfin/api';
import type { Item } from '../jellyfin/types';
import { jf } from './session.svelte';

/** Libraries the plugin shows: what holds video. Music, books and photos are left to their own players. */
const SHOWN = new Set(['movies', 'tvshows', 'homevideos', 'mixed', 'boxsets', 'musicvideos', 'folders']);
const shown = (library: Item) => !library.CollectionType || SHOWN.has(String(library.CollectionType).toLowerCase());

/** What a library lists at its top: films and series, or in a library of neither whatever it holds. */
export function kindsOf(library: Pick<Item, 'CollectionType'>): string {
  switch (String(library.CollectionType ?? '').toLowerCase()) {
    case 'movies': return 'Movie';
    case 'tvshows': return 'Series';
    case 'boxsets': return 'BoxSet';
    case 'musicvideos': return 'MusicVideo';
    default: return '';
  }
}

export interface Home {
  libraries: Item[];
  resume: Item[];
  nextUp: Item[];
  latest: { library: Item; items: Item[] }[];
}

/** The question for the libraries while it is under way: the home page and its first shelf ask it once between them. */
let viewsAsked: { of: string; answer: Promise<Item[]> } | null = null;

export function libraries(): Promise<Item[]> {
  const of = `${jf.account?.serverId}|${jf.account?.userId}`;
  if (viewsAsked?.of === of) return viewsAsked.answer;
  const asked = { of, answer: jf.ask(async (api) => ((await api.libraries())?.Items ?? []).filter(shown)) };
  viewsAsked = asked;
  const done = () => {
    if (viewsAsked === asked) viewsAsked = null;
  };
  asked.answer.then(done, done);
  return asked.answer;
}

/** The home page: what is under way, what is next, and the newest of each library. A row the server refused is left out. */
export function home(): Promise<Home> {
  return jf.ask(async (api) => {
    const [resume, nextUp, all] = await Promise.all([api.resume().catch(() => null), api.nextUp(16, undefined, false).catch(() => null), libraries()]);
    const fresh = all.filter((l) => String(l.CollectionType).toLowerCase() !== 'boxsets').slice(0, 8);
    const latest = await Promise.all(fresh.map((l) => api.latest(l.Id, 16).catch(() => [])));
    return {
      libraries: all,
      resume: resume?.Items ?? [],
      nextUp: nextUp?.Items ?? [],
      latest: fresh.map((library, i) => ({ library, items: Array.isArray(latest[i]) ? latest[i] : [] })).filter((l) => l.items.length),
    };
  });
}

export interface Favorites {
  movies: Item[];
  series: Item[];
  episodes: Item[];
}

export function favorites(): Promise<Favorites> {
  return jf.ask(async (api) => {
    const of = async (kinds: string) => (await api.items({ kinds, favorite: true, limit: 100 }))?.Items ?? [];
    const [movies, series, episodes] = await Promise.all([of('Movie'), of('Series'), of('Episode')]);
    return { movies, series, episodes };
  });
}

export interface Page {
  items: Item[];
  total: number;
}

/** A part of a list: of a library, of a folder, of what a person is in. */
export function list(listing: Listing): Promise<Page> {
  return jf.ask(async (api) => {
    const page = await api.items(listing);
    const items = page?.Items ?? [];
    return { items, total: page?.TotalRecordCount ?? (listing.start ?? 0) + items.length };
  });
}

/** The genres there are in a library, by name. */
export function genres(parentId: string): Promise<string[]> {
  return jf.ask(async (api) => ((await api.genres(parentId))?.Items ?? []).map((g) => g.Name ?? '').filter(Boolean));
}

/** One item with everything a title's page shows: people, versions, chapters. */
/**
 * Items asked for, by id, for the account and the revision they were asked at: a page opened from a card the home
 * asked ahead (`itemsAhead`) is drawn at once. A revision is what the server knows of the viewer moving (a film
 * ended, a mark set), so what is kept is never older than the viewer's own last change.
 */
const asked = new Map<string, { item: Promise<Item>; value?: Item }>();
let askedOf = '';
const ITEMS_AHEAD = 40;
const ITEMS_AT_ONCE = 3;
const KEPT_ITEMS = 200;

function keptItems() {
  const of = `${jf.account?.serverId}|${jf.account?.userId}|${jf.revision}`;
  if (of !== askedOf) {
    asked.clear();
    askedOf = of;
  }
  return asked;
}

/** An item, the one asked for already when there is one; `fresh` asks the server again and keeps its answer instead. */
export function item(id: string, fresh = false): Promise<Item> {
  const kept = keptItems();
  const had = kept.get(id);
  if (had && !fresh) return had.item;
  const entry: { item: Promise<Item>; value?: Item } = { item: jf.ask((api) => api.item(id)) };
  entry.item.then(
    (value) => (entry.value = value),
    () => kept.get(id) === entry && kept.delete(id),
  );
  if (kept.size >= KEPT_ITEMS) kept.delete(kept.keys().next().value!);
  kept.set(id, entry);
  return entry.item;
}

/** An item already answered, for a page to draw at once; null when it is still to be asked. */
export function itemNow(id: string): Item | null {
  return keptItems().get(id)?.value ?? null;
}

/** The items of the cards a page shows, asked a few at a time, so that the page each opens is drawn at once. */
export async function itemsAhead(ids: readonly string[]): Promise<void> {
  const kept = keptItems();
  const wanted = [...new Set(ids)].filter((id) => id && !kept.has(id)).slice(0, ITEMS_AHEAD);
  // The ids are of this server, this account and what it knew: none of them is asked once any of that changed (a
  // sign-out and another sign-in while the queue went on).
  const of = askedOf;
  let next = 0;
  const one = async () => {
    while (next < wanted.length) {
      keptItems();
      if (askedOf !== of) return;
      await item(wanted[next++]).catch(() => {});
    }
  };
  await Promise.all(Array.from({ length: ITEMS_AT_ONCE }, one));
}

/** Who a person is, as the server knows them. */
export function person(id: string): Promise<Item> {
  return jf.ask((api) => api.person(id));
}

export interface SeriesPage {
  series: Item;
  seasons: Item[];
  /** The episode to watch next; the first one when the server names none; null for a series without episodes. */
  next: Item | null;
}

export function series(id: string): Promise<SeriesPage> {
  return jf.ask(async (api) => {
    const [series, seasons, next] = await Promise.all([api.item(id), api.seasons(id), api.nextUp(1, id).catch(() => null)]);
    let first = next?.Items?.[0] ?? null;
    // Seen to its end, the server names nothing: the page still has a way to play it, from its first episode.
    if (!first) {
      const all = (await api.episodes(id, undefined, '').catch(() => null))?.Items ?? [];
      first = all.find((e) => e.ParentIndexNumber !== 0) ?? all[0] ?? null;
    }
    return { series, seasons: seasons?.Items ?? [], next: first };
  });
}

export function episodes(seriesId: string, seasonId: string): Promise<Item[]> {
  return jf.ask(async (api) => (await api.episodes(seriesId, seasonId))?.Items ?? []);
}

/** Titles like this one; none when the server cannot say. */
export function similar(id: string): Promise<Item[]> {
  return jf.ask(async (api) => (await api.similar(id).catch(() => null))?.Items ?? []);
}

/** What a collection holds, in the collection's own order. */
export function collection(id: string): Promise<Item[]> {
  return jf.ask(async (api) => (await api.items({ parentId: id, kinds: '', recursive: false, limit: 300, sortBy: 'PremiereDate' }))?.Items ?? []);
}

export function search(words: string): Promise<{ items: Item[]; people: Item[] }> {
  return jf.ask(async (api) => {
    const [items, people] = await Promise.all([api.search(words), api.people(words).catch(() => null)]);
    return { items: items?.Items ?? [], people: (people?.Items ?? []).filter((p) => p.ImageTags?.Primary) };
  });
}

/** Marks a title seen or not. The pages that show it ask again (`jf.revision`): an episode's series, whose unwatched ones are counted, too. */
export async function setPlayed({ Id: id, SeriesId: series }: Item, played: boolean): Promise<void> {
  await jf.ask((api) => api.setPlayed(id, played));
  jf.touch(id, series);
}

/** Puts a title among the viewer's favourites, or takes it out. */
export async function setFavorite(id: string, favorite: boolean): Promise<void> {
  await jf.ask((api) => api.setFavorite(id, favorite));
  jf.touch(id);
}

/**
 * A list as it was read at `revision`, for one that is not read again whole when a mark moved (a random order, a long
 * list, "More like this"): asks the server for the items that changed since alone, and answers with what puts them in
 * their places. Null when none of them is in the list.
 */
export async function changed(items: readonly Item[], revision: number): Promise<((items: Item[]) => Item[]) | null> {
  const ids = jf.movedSince(revision).filter((id) => items.some((i) => i.Id === id));
  if (!ids.length) return null;
  const now = new Map(((await jf.ask((api) => api.cards(ids)))?.Items ?? []).map((i) => [i.Id, i]));
  return (list) => list.map((i) => now.get(i.Id) ?? i);
}
