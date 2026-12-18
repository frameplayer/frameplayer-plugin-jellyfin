<script lang="ts">
  // The marks of a title, a row of quiet buttons: watched or not, a favourite or not. What stands inside the tag
  // goes after them (an episode's way to its series).
  import { t, toast } from '@frameplayer/plugin';
  import type { Snippet } from 'svelte';
  import type { Item } from '../jellyfin/types';
  import { setFavorite, setPlayed } from '../state/library';

  let { item, children }: { item: Item; children?: Snippet } = $props();

  /** A heart, drawn with the player's stroke. */
  const HEART = 'M12 20.5l-7.4-7.3a4.9 4.9 0 0 1 6.9-7l.5.5.5-.5a4.9 4.9 0 0 1 6.9 7z';

  // What the server said, until a press here says otherwise; the page's next answer about the item takes over.
  let played = $derived(item.UserData?.Played === true);
  let favorite = $derived(item.UserData?.IsFavorite === true);
  let busy = $state<'' | 'played' | 'favorite'>('');

  async function mark(what: 'played' | 'favorite') {
    if (busy) return;
    busy = what;
    try {
      if (what === 'played') {
        await setPlayed(item.Id, !played);
        played = !played;
      } else {
        await setFavorite(item.Id, !favorite);
        favorite = !favorite;
      }
    } catch {
      void toast(t('error.unreachable')).catch(() => {});
    } finally {
      busy = '';
    }
  }
</script>

<fp-row gap="s">
  <fp-button kind="quiet" icon="check" busy={busy === 'played'} onpress={() => mark('played')}>
    {played ? t('mark.unwatched') : t('mark.watched')}
  </fp-button>
  <fp-button kind="quiet" glyph={HEART} busy={busy === 'favorite'} onpress={() => mark('favorite')}>
    {favorite ? t('mark.unfavorite') : t('mark.favorite')}
  </fp-button>
  {@render children?.()}
</fp-row>
