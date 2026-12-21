<script lang="ts">
  // The page of something that plays (a film, an episode, a video): which version, soundtrack and subtitles,
  // the buttons that play it, its marks, its people and what is like it.
  import { app, t } from '@frameplayer/plugin';
  import { untrack } from 'svelte';
  import { Marks } from '../components/Marks.svelte';
  import TitleMarks from '../components/TitleMarks.svelte';
  import TitlePeople from '../components/TitlePeople.svelte';
  import TitleSimilar from '../components/TitleSimilar.svelte';
  import type { Item } from '../jellyfin/types';
  import { tracksOf } from '../lib/film';
  import { backdrop, facts, overview, pageName, picture, remaining, secondName, sourceName, stoppedAt, streamName } from '../lib/items';
  import { clock, playerSince, toSeconds } from '../lib/util';
  import type { PageProps } from '../state/nav.svelte';
  import { playOrSay, type Choice } from '../state/playing';
  import { jf } from '../state/session.svelte';

  let { place, nav, memo, item }: PageProps & { item: Item } = $props();
  // The page's keep is one object for as long as the page is shown.
  const kept = untrack(() => memo);

  const api = $derived(jf.api!);

  // What the viewer chose here, kept for when they come back. Undefined: not touched, and not sent.
  let sourceId = $state<string | undefined>(kept.source);
  let audio = $state<string | undefined>(kept.audio);
  /** 'off', or a track's index. */
  let subtitle = $state<string | undefined>(kept.subtitle);
  $effect(() => {
    kept.source = sourceId;
    kept.audio = audio;
    kept.subtitle = subtitle;
  });

  const sources = $derived(item.MediaSources ?? []);
  const source = $derived(sources.find((s) => s.Id === sourceId) ?? sources[0]);
  const tracks = $derived(tracksOf(source));
  /** The soundtrack the version plays unless told otherwise. */
  const ownAudio = $derived((tracks.audio.find((s) => s.Index === source?.DefaultAudioStreamIndex) ?? tracks.audio[0])?.Index);
  const audioValue = $derived(audio !== undefined && tracks.audio.some((s) => String(s.Index) === audio) ? audio : String(ownAudio ?? ''));
  const subtitleValue = $derived(subtitle === 'off' || tracks.subtitles.some((s) => String(s.Index) === subtitle) ? subtitle! : 'auto');

  function setSource(id: string) {
    if (id === source?.Id) return;
    sourceId = id;
    // Another file has other tracks: back to its own.
    audio = undefined;
    subtitle = undefined;
  }

  /** What `play` is told: only what was chosen here. */
  function choice(): Choice {
    const out: Choice = {};
    if (source && (sourceId !== undefined || source.Id !== sources[0]?.Id)) out.sourceId = source.Id;
    if (audio !== undefined && audioValue === audio) out.audio = Number(audio);
    if (subtitleValue === 'off') out.subtitle = 'off';
    else if (subtitleValue !== 'auto') out.subtitle = Number(subtitleValue);
    return out;
  }

  const at = $derived(stoppedAt(item));
  /** How far in it was left, from 0 to 1: a line along the button that goes on. */
  const part = $derived.by(() => {
    const length = toSeconds(item.RunTimeTicks);
    return at > 0 && length > 0 ? Math.min(1, at / length) : undefined;
  });
  const marks = new Marks(() => item);
  /** How much is left of it, said under the pointer over the button that goes on. */
  const left = $derived(remaining(item));
  // Starting over is an icon alone, which leaves the row room for the soundtrack and the subtitles. It is drawn here:
  // an arrow round against the clock, filled and as heavy as the `play` beside it. The player's own `start` is a bar
  // and a triangle, which reads as "the previous film": it stands in only where shapes are not drawn. A player before
  // 2.0.0-beta.110 has no round button, and is given the arrow as a line.
  const round = playerSince(app.version, 110);
  const RESTART = [
    { d: 'M12 4.4A8.4 8.4 0 1 1 3.6 12.8A1.1 1.1 0 0 1 5.8 12.8A6.2 6.2 0 1 0 12 6.6z' },
    { d: 'M12.6 2.6V8.4A1.1 1.1 0 0 1 10.9 9.3L7.4 6.4A1.1 1.1 0 0 1 7.4 4.6L10.9 1.7A1.1 1.1 0 0 1 12.6 2.6z' },
  ];
  const RESTART_LINE = 'M4.5 12.5a7.5 7.5 0 1 0 2.3-5.4L4.6 9.1M4.5 4.7v4.5h4.5';
  let busy = $state<'' | 'play' | 'restart'>('');
  async function start(what: 'play' | 'restart') {
    if (busy) return;
    busy = what;
    try {
      await playOrSay(item.Id, what === 'restart' ? { ...choice(), resume: false } : choice());
    } finally {
      busy = '';
    }
  }

  // The page's own name stands on the page; over it, whose page this is.
  $effect(() => place.title(t('section.library')));
</script>

{#snippet tracksOfIt(compact: boolean)}
  {#if tracks.audio.length > 1}
    <fp-select
      {compact}
      icon="audio"
      label={t('pick.audio')}
      value={audioValue}
      choices={tracks.audio.map((s) => ({ value: String(s.Index), label: streamName(s) }))}
      onchange={(e) => (audio = e.value)}
    />
  {/if}
  {#if tracks.subtitles.length}
    <fp-select
      {compact}
      icon="subs"
      label={t('pick.subtitles')}
      value={subtitleValue}
      choices={[
        { value: 'auto', label: t('pick.auto') },
        { value: 'off', label: t('pick.off') },
        ...tracks.subtitles.map((s) => ({ value: String(s.Index), label: streamName(s) })),
      ]}
      onchange={(e) => (subtitle = e.value === 'auto' ? undefined : e.value)}
    />
  {/if}
{/snippet}

<fp-detail
  title={pageName(item)}
  subtitle={secondName(item)}
  facts={facts(item)}
  text={overview(item)}
  image={picture(api, item)}
  backdrop={backdrop(api, item)}
  actions={marks.actions}
  onaction={(e) => marks.press(e.id)}
  back={t('back')}
  onback={nav.back}
>
  <!-- A player from 2.0.0-beta.104 draws the soundtrack and the subtitles as small buttons beside Play; one before
       that draws every choice at full size, in a row of their own. -->
  {#if sources.length > 1 || (!marks.inTitle && (tracks.audio.length > 1 || tracks.subtitles.length))}
    <fp-row gap="m" align="end">
      {#if sources.length > 1}
        <fp-select
          label={t('pick.version')}
          value={source?.Id}
          choices={sources.map((s) => ({ value: s.Id, label: sourceName(s) }))}
          onchange={(e) => setSource(e.value)}
        />
      {/if}
      {#if !marks.inTitle}
        {@render tracksOfIt(false)}
      {/if}
    </fp-row>
  {/if}

  <fp-row gap="s" align="center">
    {#if at > 0}
      <fp-button kind="primary" icon="play" progress={part} tip={left ? t('play.left', { time: left }) : undefined} busy={busy === 'play'} onpress={() => start('play')}>
        {t('play.resume', { time: clock(at) })}
      </fp-button>
      {#if round}
        <fp-button kind="primary" size="l" icon="start" glyph={RESTART} label={t('play.restart')} busy={busy === 'restart'} onpress={() => start('restart')} />
      {:else}
        <fp-button glyph={RESTART_LINE} label={t('play.restart')} busy={busy === 'restart'} onpress={() => start('restart')} />
      {/if}
    {:else}
      <fp-button kind="primary" icon="play" busy={busy === 'play'} onpress={() => start('play')}>{t('play.play')}</fp-button>
    {/if}
    {#if marks.inTitle}
      {@render tracksOfIt(true)}
    {:else}
      <TitleMarks {marks} />
    {/if}
    {#if item.Type === 'Episode' && item.SeriesId}
      <fp-button kind="quiet" icon="tv" onpress={() => nav.go({ kind: 'item', id: item.SeriesId!, seen: { title: pageName(item), image: picture(api, item) } })}>{t('title.series')}</fp-button>
    {/if}
  </fp-row>

  <TitlePeople {item} {nav} />
  <TitleSimilar id={item.Id} {nav} {memo} />
</fp-detail>
