// Which title an item is in the public catalogs (`Film.ids`). Pure.

import type { FilmIds } from '@frameplayer/plugin';
import type { Item } from '../jellyfin/types';

/** An item's numbers in the catalogs. The server's plugins and .nfo files write the names in their own case. */
function numbersOf(item: Item | undefined) {
  const said = new Map(Object.entries(item?.ProviderIds ?? {}).map(([name, id]) => [name.toLowerCase(), id ?? '']));
  const number = (name: string) => {
    const id = said.get(name) ?? '';
    return /^[1-9]\d{0,8}$/.test(id) ? Number(id) : undefined;
  };
  const only = (ids: FilmIds) => {
    const given = Object.entries(ids).filter(([, id]) => id !== undefined);
    return given.length ? (Object.fromEntries(given) as FilmIds) : undefined;
  };
  const imdb = said.get('imdb') ?? '';
  return {
    /** One season of an anime, or a part of one. */
    entry: only({ mal: number('myanimelist'), anilist: number('anilist'), anidb: number('anidb') }),
    /** A film, or a whole series. */
    whole: only({ tmdb: number('tmdb'), imdb: /^tt\d{1,12}$/.test(imdb) ? imdb : undefined }),
  };
}

/**
 * Which title it is in the public catalogs: the player finds the openings and the credits other viewers marked by
 * it. Undefined where the numbers would be another episode's, since a wrong opening is worse than none.
 *
 * An anime's entry is one season: the season's own, or the series' for its first. The other catalogs number the
 * series through its seasons, as the library does.
 */
export function idsOf(item: Item, series?: Item, season?: Item): FilmIds | undefined {
  if (item.Type === 'Movie') {
    const { whole, entry } = numbersOf(item);
    return whole ?? entry;
  }
  const { ParentIndexNumber: s, IndexNumber: episode, IndexNumberEnd: end } = item;
  // The specials are numbered differently everywhere, and no one marked two episodes as one file.
  if (item.Type !== 'Episode' || !s || !episode || (end && end !== episode)) return undefined;
  const { entry, whole } = numbersOf(series);
  const own = numbersOf(season).entry ?? (s === 1 ? entry : undefined);
  if (own) return { ...own, episode };
  const aired = !series?.DisplayOrder || series.DisplayOrder.toLowerCase() === 'aired';
  return whole && aired ? { ...whole, season: s, episode } : undefined;
}
