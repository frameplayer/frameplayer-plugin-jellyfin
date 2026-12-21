// What the player is handed for one film, made from the server's answer about it (`PlaybackInfo`).
//
// Pure: the item, the server's answer and the viewer's choice in; the film for `player.open` (or for `open`'s
// answer) and what the server is told about its playback out. Nothing is asked here.

import type { Film, FilmIds, FilmVariant, QueuedFilm } from '@frameplayer/plugin';
import type { Api } from '../jellyfin/api';
import type { Item, MediaSegment, MediaSource, MediaStream, PlaybackInfo, PlayState } from '../jellyfin/types';
import { episodeCode, playTitle, sourceName, stoppedAt, streamName } from './items';
import { toSeconds } from './util';

/** What the viewer chose for one playing. Everything left out is the server's default. */
export interface Choice {
  /** `false`: from the beginning, whatever anybody remembers. */
  resume?: boolean;
  /** A soundtrack, by the stream's index on the server. */
  audio?: number;
  /** A subtitle track by the stream's index on the server, or `'off'`. */
  subtitle?: number | 'off';
  /** A version of the film, by its media source's id. */
  sourceId?: string;
}

/** What is remembered of a film that plays, to tell the server about it. */
export interface Made {
  film: Film;
  state: PlayState;
  method: PlayState['PlayMethod'];
  /** The server's index of each track the player counts, in the player's order: its place from 1 is the index here plus one. */
  tracks: { audio: number[]; subtitle: number[] };
}

/** The soundtracks and the subtitles of a version, by where they are. */
export function tracksOf(source: MediaSource | undefined) {
  const streams = source?.MediaStreams ?? [];
  const subtitles = streams.filter((s) => s.Type === 'Subtitle');
  return {
    audio: streams.filter((s) => s.Type === 'Audio' && !s.IsExternal),
    /** Inside the file. */
    inside: subtitles.filter((s) => !s.IsExternal),
    /** Files beside it. */
    beside: subtitles.filter((s) => s.IsExternal),
    subtitles,
  };
}

/** The format a text subtitle track is asked for as a file; undefined for one that is a picture. */
function fileFormat(stream: MediaStream): string | undefined {
  const codec = String(stream.Codec ?? '').toLowerCase();
  const text = stream.IsTextSubtitleStream ?? /^(srt|subrip|ass|ssa|vtt|webvtt|mov_text|text|smi|ttml|microdvd)$/.test(codec);
  if (!text || stream.SupportsExternalStream === false) return undefined;
  if (codec === 'ass' || codec === 'ssa') return 'ass';
  if (codec === 'vtt' || codec === 'webvtt') return 'vtt';
  return 'srt';
}

/** A film's id among its `variants`: the version, and in a converted stream the soundtrack too. */
export const variantId = (sourceId: string, audio?: number): string => (audio === undefined ? sourceId : `${sourceId}|a${audio}`);

/** The version and the soundtrack a variant's id names. */
export function parseVariant(id: string): Pick<Choice, 'sourceId' | 'audio'> {
  const [sourceId, audio] = id.split('|a');
  const index = Number(audio);
  return audio !== undefined && Number.isInteger(index) ? { sourceId, audio: index } : { sourceId };
}

/** When the viewer last played it, by the server, in milliseconds; undefined when it does not say. */
function lastPlayed(item: Item): number | undefined {
  const at = Date.parse(item.UserData?.LastPlayedDate ?? '');
  return Number.isFinite(at) && at > 0 ? at : undefined;
}

/** The opening and the credits, where the server knows them. */
export function skipOf(segments: readonly MediaSegment[] | undefined): Film['skip'] {
  const span = (type: string) => {
    const found = segments?.find((s) => s.Type === type);
    const start = toSeconds(found?.StartTicks);
    const end = toSeconds(found?.EndTicks);
    return found && end > start ? { start, end } : undefined;
  };
  const intro = span('Intro');
  const credits = span('Outro');
  return intro || credits ? { ...(intro && { intro }), ...(credits && { credits }) } : undefined;
}

/** An episode as the player's queue names it. */
export const queued = (episode: Item): QueuedFilm => ({ key: episode.Id, title: [episodeCode(episode), episode.Name].filter(Boolean).join(' · ') || undefined });

export interface FilmInput {
  api: Api;
  /** The item, with its `MediaSources` and `Chapters`. */
  item: Item;
  info: PlaybackInfo | null;
  choice?: Choice;
  /** The film's `source`: which server, since two servers have films under the same ids. Never its address. */
  serverId: string;
  /** An episode's series, in its order. */
  episodes?: readonly Item[];
  segments?: readonly MediaSegment[];
  ids?: FilmIds;
  /** The file itself whatever the server would rather send: for a film the player only reads the ends of. */
  asFile?: boolean;
}

/** The film and its report state; null when the server has no stream of it for this player. */
export function filmOf({ api, item, info, choice = {}, serverId, episodes, segments, ids, asFile }: FilmInput): Made | null {
  const source = info?.MediaSources?.find((s) => s.Id === choice.sourceId) ?? info?.MediaSources?.[0];
  if (!source) return null;
  const { audio, inside, beside, subtitles } = tracksOf(source);

  const audioIndex = choice.audio ?? source.DefaultAudioStreamIndex;
  const subtitleIndex = choice.subtitle === 'off' ? -1 : (choice.subtitle ?? source.DefaultSubtitleStreamIndex);
  const direct = !!(source.SupportsDirectPlay || source.SupportsDirectStream);
  const converted = !direct && !!(source.SupportsTranscoding && source.TranscodingUrl);
  // Played as the file it is, with every track in it; else as the one stream the server makes.
  const whole = direct || !!asFile;
  if (!whole && !converted) return null;

  // The subtitle files: the ones beside a film played as it is; of a converted stream, which carries none of its
  // own, every text track, which the server takes out of the file.
  const files = (whole ? beside : subtitles).map((stream) => ({ stream, format: fileFormat(stream) })).filter((f) => f.format).slice(0, 32);
  // The player counts the film's own tracks first, then the files in their order.
  const counted = [...(whole ? inside : []), ...files.map((f) => f.stream)];
  const place = (list: readonly MediaStream[], index: number | undefined) => {
    const at = list.findIndex((s) => s.Index === index);
    return at < 0 ? undefined : at + 1;
  };

  const method: PlayState['PlayMethod'] = whole ? (source.SupportsDirectStream && !source.SupportsDirectPlay ? 'DirectStream' : 'DirectPlay') : 'Transcode';
  const film: Film = {
    key: item.Id,
    source: serverId,
    url: whole ? api.fileUrl(item.Id, source, info?.PlaySessionId) : api.transcodeUrl(source),
    title: playTitle(item),
    headers: api.streamHeaders(),
    // Watched together, the others may open it with their own sign-in: the item's id and the server's are the same for
    // everybody who has an account there, and neither says where the server is or whose account asked.
    shareable: true,
  };
  // An episode's season: a soundtrack chosen in one episode is chosen in the next.
  if (item.Type === 'Episode' && (item.SeasonId || item.SeriesId)) film.group = item.SeasonId || item.SeriesId;

  if (choice.resume === false) film.startAt = 0;
  else {
    const at = stoppedAt(item);
    const when = lastPlayed(item);
    // "From the start" is said too when the server knows when: seen to its end elsewhere since the player's own record.
    if (at > 0 || when) film.resume = when ? { position: at, updatedAt: when } : { position: at };
  }

  // Tracks are named only where the viewer chose, or the server's choice for them is not the file's own first:
  // otherwise the player's memory of the season decides.
  if (whole) {
    const own = audio.find((s) => s.IsDefault) ?? audio[0];
    if (choice.audio !== undefined || (audioIndex !== undefined && own && audioIndex !== own.Index)) {
      const at = place(audio, audioIndex);
      if (at) film.audio = at;
    }
  }
  if (choice.subtitle === 'off') film.subtitle = false;
  else if (typeof subtitleIndex === 'number' && subtitleIndex >= 0) {
    const at = place(counted, subtitleIndex);
    if (at) film.subtitle = at;
  }
  if (files.length) {
    film.subtitles = files.map(({ stream, format }) => ({
      url: api.subtitleUrl(item.Id, source.Id, stream.Index, format!),
      title: streamName(stream),
      ...(stream.Language && { lang: stream.Language }),
    }));
  }

  const chapters = (item.Chapters ?? []).map((c) => ({ start: toSeconds(c.StartPositionTicks), ...(c.Name && { title: c.Name }) })).slice(0, 500);
  if (chapters.length > 1) film.chapters = chapters;
  const skip = skipOf(segments);
  if (skip) film.skip = skip;
  if (ids) film.ids = ids;

  // The film's other streams, for the player's audio menu: its versions, and the soundtracks of a converted
  // stream, which carries one of them.
  const versions = item.MediaSources ?? [];
  const variants: FilmVariant[] = [];
  if (!whole && audio.length > 1) {
    for (const stream of audio) variants.push({ id: variantId(source.Id, stream.Index), label: streamName(stream), ...(stream.Language && { lang: stream.Language }) });
    for (const version of versions) if (version.Id !== source.Id) variants.push({ id: variantId(version.Id), label: sourceName(version) });
    film.variant = variantId(source.Id, audio.some((s) => s.Index === audioIndex) ? audioIndex : audio[0].Index);
  } else if (versions.length > 1) {
    for (const version of versions) variants.push({ id: variantId(version.Id), label: sourceName(version) });
    if (!versions.some((v) => v.Id === source.Id)) variants.push({ id: variantId(source.Id), label: sourceName(source) });
    film.variant = variantId(source.Id);
  }
  if (variants.length > 1) film.variants = variants.slice(0, 64);
  else delete film.variant;

  if (episodes?.some((e) => e.Id === item.Id)) film.episodes = episodes.slice(0, 5000).map(queued);

  const state: PlayState = {
    ItemId: item.Id,
    MediaSourceId: source.Id,
    PlaySessionId: info?.PlaySessionId,
    PlayMethod: method,
    AudioStreamIndex: typeof audioIndex === 'number' ? audioIndex : undefined,
    SubtitleStreamIndex: typeof subtitleIndex === 'number' ? subtitleIndex : undefined,
    CanSeek: true,
  };
  return { film, state, method, tracks: { audio: whole ? audio.map((s) => s.Index) : [], subtitle: counted.map((s) => s.Index) } };
}
