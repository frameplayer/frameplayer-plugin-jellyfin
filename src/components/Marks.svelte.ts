// The marks of a title: watched or not, a favourite or not. One keep of them for a page, drawn two ways: as the
// round buttons at the end of the title's line (`actions`, a player from 2.0.0-beta.104), or as two buttons in the
// row that plays the title (`TitleMarks`, for a player before that, which leaves `actions` out).

import { app, t, toast } from '@frameplayer/plugin';
import type { Item } from '../jellyfin/types';
import { playerSince } from '../lib/util';
import { setFavorite, setPlayed } from '../state/library';

type What = 'watched' | 'favorite';

export class Marks {
  readonly #item: () => Item;
  // What the server said, until a press here says otherwise; the page's next answer about the item takes over.
  played = $derived.by(() => this.#item().UserData?.Played === true);
  favorite = $derived.by(() => this.#item().UserData?.IsFavorite === true);
  busy = $state<'' | What>('');
  /** Whether the player draws `actions`: else the page draws the buttons itself. */
  readonly inTitle = playerSince(app.version, 104);

  constructor(item: () => Item) {
    this.#item = item;
  }

  /** What `fp-detail` is given as `actions`. A label is the same whether the mark is set or not. */
  get actions() {
    return [
      { id: 'watched', icon: 'check' as const, label: t('mark.watched_short'), on: this.played, busy: this.busy === 'watched' },
      { id: 'favorite', icon: 'heart' as const, label: t('mark.favorite_short'), on: this.favorite, busy: this.busy === 'favorite' },
    ];
  }

  /** A mark was pressed: `onaction` gives its id. */
  press = async (id: string): Promise<void> => {
    if (this.busy || (id !== 'watched' && id !== 'favorite')) return;
    this.busy = id;
    try {
      const item = this.#item();
      if (id === 'watched') {
        await setPlayed(item.Id, !this.played);
        this.played = !this.played;
      } else {
        await setFavorite(item.Id, !this.favorite);
        this.favorite = !this.favorite;
      }
    } catch {
      void toast(t('error.unreachable')).catch(() => {});
    } finally {
      this.busy = '';
    }
  };
}
