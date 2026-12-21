// The menu of a title's card ("…" on it, or a right click): the marks its page has, set without opening it. Drawn by a
// player from 2.0.0-beta.119; one before that shows none, and the marks are on the title's page.

import { t, toast } from '@frameplayer/plugin';
import type { Item } from '../jellyfin/types';
import { isPlayable } from '../lib/items';
import { setFavorite, setPlayed } from '../state/library';

/** What each row does is in its id, not in the item: what the viewer read is what is asked of the server. */
type Row = 'watched' | 'unwatched' | 'favorite' | 'unfavorite';

/** The rows for an item: none for what has no marks on its page (a folder, a collection). */
export function menuOf(item: Item): { id: Row; label: string; icon: 'check' | 'heart' }[] | undefined {
  if (!isPlayable(item) && item.Type !== 'Series') return undefined;
  const watched: Row = item.UserData?.Played === true ? 'unwatched' : 'watched';
  const favorite: Row = item.UserData?.IsFavorite === true ? 'unfavorite' : 'favorite';
  return [
    { id: watched, icon: 'check', label: t(`mark.${watched}`) },
    { id: favorite, icon: 'heart', label: t(`mark.${favorite}`) },
  ];
}

const say = (words: string) => void toast(words).catch(() => {});

/** A row was chosen. The cards on screen follow from `jf.revision`, as after a mark on the title's page. */
export async function chosen(item: Item, id: string): Promise<void> {
  try {
    if (id === 'watched' || id === 'unwatched') await setPlayed(item, id === 'watched');
    else if (id === 'favorite' || id === 'unfavorite') {
      await setFavorite(item.Id, id === 'favorite');
      // A card shows a tick for what is watched, and nothing for a favourite.
      say(t(id === 'favorite' ? 'mark.favorited' : 'mark.unfavorited'));
    }
  } catch {
    say(t('error.unreachable'));
  }
}
