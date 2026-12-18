<script lang="ts">
  // The marks of a title for a player that has no place for them in the title's line: two buttons in the row that
  // plays it, right after its buttons. Each names the mark in a word; one that is set stands out as a filled
  // button, and its label says what the next press does.
  import { t } from '@frameplayer/plugin';
  import type { Marks } from './Marks.svelte';

  let { marks }: { marks: Marks } = $props();

  /** A heart, drawn with the player's stroke: that player has no `heart` icon. */
  const HEART = 'M12 20.5l-7.4-7.3a4.9 4.9 0 0 1 6.9-7l.5.5.5-.5a4.9 4.9 0 0 1 6.9 7z';
</script>

<fp-button kind={marks.played ? 'normal' : 'quiet'} icon="check" label={marks.played ? t('mark.unwatched') : t('mark.watched')} busy={marks.busy === 'watched'} onpress={() => marks.press('watched')}>
  {t('mark.watched_short')}
</fp-button>
<fp-button kind={marks.favorite ? 'normal' : 'quiet'} glyph={HEART} label={marks.favorite ? t('mark.unfavorite') : t('mark.favorite')} busy={marks.busy === 'favorite'} onpress={() => marks.press('favorite')}>
  {t('mark.favorite_short')}
</fp-button>
