<script lang="ts">
  // The page of something that plays (a film, an episode, a video): which version, soundtrack and subtitles,
  // the buttons that play it, its marks, its people and what is like it.
  import { t } from '@frameplayer/plugin';
  import { untrack } from 'svelte';
  import TitleMarks from '../components/TitleMarks.svelte';
  import TitlePeople from '../components/TitlePeople.svelte';
  import TitleSimilar from '../components/TitleSimilar.svelte';
  import type { Item } from '../jellyfin/types';
  import { tracksOf } from '../lib/film';
  import { facts, overview, picture, progress, secondName, sourceName, stoppedAt, streamName } from '../lib/items';
  import { clock, toSeconds } from '../lib/util';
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
  const watched = $derived.by(() => {
    const length = toSeconds(item.RunTimeTicks);
    return progress(item) ?? (length > 0 ? Math.min(1, at / length) : 0);
  });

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
  $effect(() => place.title(t('manifest.name')));
</script>

<fp-detail
  title={item.Name ?? ''}
  subtitle={secondName(item)}
  facts={facts(item)}
  text={overview(item)}
  image={picture(api, item)}
  back={t('back')}
  onback={nav.back}
>
  {#if item.Taglines?.[0]}
    <fp-text tone="muted">{item.Taglines[0]}</fp-text>
  {/if}

  {#if sources.length > 1 || tracks.audio.length > 1 || tracks.subtitles.length}
    <fp-row gap="m" align="end">
      {#if sources.length > 1}
        <fp-select
          label={t('pick.version')}
          value={source?.Id}
          choices={sources.map((s) => ({ value: s.Id, label: sourceName(s) }))}
          onchange={(e) => setSource(e.value)}
        />
      {/if}
      {#if tracks.audio.length > 1}
        <fp-select
          label={t('pick.audio')}
          value={audioValue}
          choices={tracks.audio.map((s) => ({ value: String(s.Index), label: streamName(s) }))}
          onchange={(e) => (audio = e.value)}
        />
      {/if}
      {#if tracks.subtitles.length}
        <fp-select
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
    </fp-row>
  {/if}

  {#if at > 0}
    <fp-progress value={watched} />
    <fp-row gap="s">
      <fp-button kind="primary" icon="play" busy={busy === 'play'} onpress={() => start('play')}>
        {t('play.resume', { time: clock(at) })}
      </fp-button>
      <fp-button busy={busy === 'restart'} onpress={() => start('restart')}>{t('play.restart')}</fp-button>
    </fp-row>
  {:else}
    <fp-row gap="s">
      <fp-button kind="primary" icon="play" busy={busy === 'play'} onpress={() => start('play')}>{t('play.play')}</fp-button>
    </fp-row>
  {/if}

  <TitleMarks {item}>
    {#if item.Type === 'Episode' && item.SeriesId}
      <fp-button kind="quiet" icon="tv" onpress={() => nav.go({ kind: 'item', id: item.SeriesId! })}>{t('title.series')}</fp-button>
    {/if}
  </TitleMarks>

  <TitlePeople {item} {nav} />
  <TitleSimilar id={item.Id} {nav} {memo} />
</fp-detail>
