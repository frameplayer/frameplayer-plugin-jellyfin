<script lang="ts">
  // The marks of a title, two buttons that stand in the row that plays it, right after its buttons: watched or
  // not, a favourite or not. Each names the mark in a word; one that is set stands out as a filled button, and
  // its label says what the next press does. What stands inside the tag goes after them (an episode's way to its
  // series).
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

<fp-button kind={played ? 'normal' : 'quiet'} icon="check" label={played ? t('mark.unwatched') : t('mark.watched')} busy={busy === 'played'} onpress={() => mark('played')}>
  {t('mark.watched_short')}
</fp-button>
<fp-button kind={favorite ? 'normal' : 'quiet'} glyph={HEART} label={favorite ? t('mark.unfavorite') : t('mark.favorite')} busy={busy === 'favorite'} onpress={() => mark('favorite')}>
  {t('mark.favorite_short')}
</fp-button>
{@render children?.()}
