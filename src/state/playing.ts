// Playing: the film the player is handed for an item, the film it asks for again from its history and its queue,
// and what the server is told while one plays.

import { log, player, t, toast, type Capabilities, type Film, type FilmIds, type PlaybackEvent, type Refusal } from '@frameplayer/plugin';
import { ServerError, Unauthorized, type Api } from '../jellyfin/api';
import { deviceProfile, UNLIMITED } from '../jellyfin/profile';
import type { Item, MediaSegment, PlayState } from '../jellyfin/types';
import { filmOf, parseVariant, type Choice, type Made } from '../lib/film';
import { idsOf } from '../lib/ids';
import { toTicks } from '../lib/util';
import { prefs } from './prefs.svelte';
import { jf } from './session.svelte';

export type { Choice } from '../lib/film';

/** The server has no stream of it for this player. */
class NoStream extends Error {}

/** A film that plays, or is about to: what was made for it and what the viewer chose. */
interface Playing {
  made: Made;
  choice: Choice;
  /** It failed once and was put in again: a second failure is the viewer's to see. */
  retried?: boolean;
  /** Something of it was seen: until then a stop says nothing of where the viewer is. */
  began?: boolean;
  /** It played to its end, and the server was told: the `stopped` that follows has nothing to add. */
  ended?: boolean;
}

/** Films handed to the player, by key, until it says which opening they are; then by its number. */
const pending = new Map<string, Playing>();
const playing = new Map<number, Playing>();
/** The highest opening known: a later one has a higher number, so an event of a lower one is not of a film just handed over. */
let newest = 0;
/** Reports go one after another: a pause must not overtake the start it follows. */
let reports: Promise<unknown> = Promise.resolve();
/** How many reports wait their turn. */
let queued = 0;
/** How long one report may take: a server that hangs must not hold the next ones, nor the player's own call. */
const REPORT_MS = 8000;
/** How long the player is made to wait for the last word about a film. */
const LAST_MS = 10_000;

/** What the player decodes, asked of it once. A player that cannot say gives none, which the server reads as "any". */
let decoders: Partial<Capabilities> | null = null;
async function capabilities(): Promise<Partial<Capabilities>> {
  if (!decoders) {
    try {
      decoders = await player.capabilities();
    } catch (e) {
      log.warn('capabilities:', String((e as Error)?.message ?? e));
      decoders = {};
    }
  }
  return decoders;
}

/** Servers before 10.10 know nothing of openings and credits: asked once. */
let noSegments = false;
async function segmentsOf(api: Api, id: string): Promise<MediaSegment[] | undefined> {
  if (noSegments) return undefined;
  try {
    return (await api.segments(id))?.Items ?? undefined;
  } catch (e) {
    if (e instanceof ServerError && (e.status === 404 || e.status === 405)) noSegments = true;
    return undefined;
  }
}

/** An episode's series in its order, for the player's queue: without the specials, unless it is one. */
async function seriesOf(api: Api, item: Item): Promise<Item[] | undefined> {
  if (item.Type !== 'Episode' || !item.SeriesId) return undefined;
  const all = (await api.episodes(item.SeriesId, undefined, '').catch(() => null))?.Items;
  return all?.filter((e) => e.ParentIndexNumber !== 0 || item.ParentIndexNumber === 0);
}

/** Which title it is in the public catalogs. An episode's own numbers are no use there: its series' and its season's are. */
async function catalogued(api: Api, item: Item): Promise<FilmIds | undefined> {
  if (item.Type !== 'Episode') return idsOf(item);
  const wanted = [item.SeriesId, item.SeasonId].filter((id): id is string => !!id);
  const known = wanted.length ? (await api.numbers(wanted).catch(() => null))?.Items : undefined;
  const of = (id: string | undefined) => known?.find((i) => i.Id === id);
  return idsOf(item, of(item.SeriesId), of(item.SeasonId));
}

interface How {
  /** Nothing will play: the player reads the film's ends, so the file itself is given. */
  prepare?: boolean;
  /** The file as it is did not play: ask the server to convert it. */
  convert?: boolean;
  /** The queue stays as it is: no need to ask for the season. */
  alone?: boolean;
}

/** Asks the server for the item and how it would send it, and makes the film. */
function build(id: string, choice: Choice, how: How = {}): Promise<Made> {
  return jf.ask(async (api) => {
    // The server asked, whichever one the viewer is at by the time it has answered: the film is known by it.
    const { serverId } = jf.account!;
    const [item, decodes] = await Promise.all([api.item(id), capabilities()]);
    const most = prefs.quality || UNLIMITED;
    const [info, episodes, segments, ids] = await Promise.all([
      api.playbackInfo(id, deviceProfile(decodes, most), {
        MaxStreamingBitrate: most,
        StartTimeTicks: 0,
        // Named always: the server reads a choice of tracks only beside the version they are of.
        MediaSourceId: choice.sourceId ?? item.MediaSources?.[0]?.Id,
        AudioStreamIndex: choice.audio,
        SubtitleStreamIndex: choice.subtitle === 'off' ? -1 : choice.subtitle,
        ...(how.convert && { EnableDirectPlay: false, EnableDirectStream: false }),
      }),
      how.alone ? undefined : seriesOf(api, item),
      segmentsOf(api, id),
      how.prepare ? undefined : catalogued(api, item),
    ]);
    const made = filmOf({ api, item, info, choice, serverId, episodes, segments, ids, asFile: how.prepare });
    if (!made) throw new NoStream();
    return made;
  });
}

/** The opening the player numbered `session` is the film handed to it under `key`. */
function claim(session: number, key: string): Playing | undefined {
  const known = playing.get(session);
  if (known) return known;
  // An opening older than one already known is over: what waits under this key is the next one's.
  if (session < newest) return undefined;
  const now = pending.get(key);
  if (!now) return undefined;
  pending.delete(key);
  playing.set(session, now);
  newest = session;
  return now;
}

/**
 * Plays an item, from a press of the viewer's. Throws why it could not, in the viewer's words: show it
 * (`toast(e.message)`). With no `choice` it goes on from where the server says it was left.
 */
export async function play(id: string, choice: Choice = {}): Promise<void> {
  let made: Made;
  try {
    made = await build(id, choice);
  } catch (e) {
    log.warn('play:', String((e as Error)?.message ?? e));
    if (e instanceof ServerError && (e.status === 403 || e.status === 404)) throw new Error(t(e.status === 403 ? 'error.forbidden' : 'error.gone'));
    throw new Error(e instanceof NoStream ? t('error.no_stream') : e instanceof Unauthorized ? t('error.expired') : t('error.unreachable'));
  }
  pending.set(made.film.key, { made, choice });
  log.info(`playing ${made.method}`);
  try {
    const { session } = await player.open(made.film);
    claim(session, made.film.key);
  } catch (e) {
    pending.delete(made.film.key);
    log.warn('open:', String((e as Error)?.message ?? e));
    throw new Error(t('error.player'));
  }
}

/** `play`, for a handler: what went wrong is said in a notice instead of thrown. Answers whether it plays. */
export async function playOrSay(id: string, choice: Choice = {}): Promise<boolean> {
  try {
    await play(id, choice);
    return true;
  } catch (e) {
    void toast((e as Error).message).catch(() => {});
    return false;
  }
}

/** An item's id as a server writes one. A key from a room is another viewer's word, and goes into a request's path. */
const ITEM_ID = /^[\w-]{1,64}$/;

/**
 * A film of this server chosen in the player's history or its queue, or named by another viewer of the server in a room
 * where they watch together: where it plays from now, or why it does not.
 */
export async function reopen(request: Parameters<NonNullable<import('@frameplayer/plugin').Plugin['open']>>[0]): Promise<Film | Refusal | void> {
  const { key, source, prepare, variant } = request;
  const refuse = (refusal: Refusal): Refusal | void => (prepare ? undefined : refusal);
  // Of a server they have since left.
  if (!jf.account || source !== jf.account.serverId) return refuse({ refused: 'unavailable', action: { section: 'library' } });
  if (!ITEM_ID.test(key)) return refuse({ refused: 'unavailable' });
  if (!jf.allowed) return refuse({ refused: 'no-access', action: { section: 'library' } });
  if (!jf.signedIn) return refuse({ refused: 'sign-in', action: { section: 'library' } });
  const choice: Choice = variant ? parseVariant(variant) : {};
  try {
    const made = await build(key, choice, { prepare, alone: !!variant });
    if (!prepare) pending.set(key, { made, choice });
    return made.film;
  } catch (e) {
    log.warn('open:', String((e as Error)?.message ?? e));
    if (e instanceof Unauthorized) return refuse({ refused: 'sign-in', action: { section: 'library' } });
    if (e instanceof NoStream) return refuse({ refused: variant ? 'no-variant' : 'unavailable' });
    if (e instanceof ServerError && e.status === 403) return refuse({ refused: 'no-access' });
    if (e instanceof ServerError && e.status === 404) return refuse({ refused: variant ? 'no-variant' : 'unavailable' });
    return refuse({ refused: 'network', action: 'retry' });
  }
}

const wait = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

function report(name: string, send: () => Promise<unknown>): Promise<unknown> {
  queued++;
  reports = reports
    .then(() => Promise.race([send(), wait(REPORT_MS)]))
    .catch((e) => log.warn(`${name}:`, String((e as Error)?.message ?? e)))
    .finally(() => queued--);
  return reports;
}

/** Where the film is, told unless the server is behind already: the next one says the same, later. */
function tick(name: string, send: () => Promise<unknown>): void {
  if (!queued) void report(name, send);
}

/** The stream did not begin: once, the server is asked for another one, converted when the file as it is was tried. */
async function recover(session: number, now: Playing): Promise<void> {
  if (now.retried) return;
  now.retried = true;
  try {
    const made = await build(now.made.film.key, now.choice, { convert: now.made.method !== 'Transcode', alone: true });
    pending.set(made.film.key, { made, choice: now.choice, retried: true });
    const { session: next } = await player.replace(session, made.film);
    claim(next, made.film.key);
    log.info(`put in again as ${made.method}`);
  } catch (e) {
    log.warn('replace:', String((e as Error)?.message ?? e));
  }
}

/** What a film of this plugin is doing, told to the server in the order it happened. */
export function playback(event: PlaybackEvent): void | Promise<void> {
  const api = jf.api;
  if (!api || !jf.signedIn || event.source !== jf.account?.serverId) return;
  const now = claim(event.session, event.key);
  if (!now) return;
  const made = now.made;

  if (event.type === 'track' && event.track) {
    const { kind, place } = event.track;
    if (kind === 'audio' && place) made.state.AudioStreamIndex = made.tracks.audio[place - 1] ?? made.state.AudioStreamIndex;
    if (kind === 'subtitle') made.state.SubtitleStreamIndex = place ? (made.tracks.subtitle[place - 1] ?? made.state.SubtitleStreamIndex) : -1;
  }
  const state: PlayState = { ...made.state, PositionTicks: toTicks(event.position), IsPaused: event.paused === true };
  if (event.type === 'started' || (event.type !== 'failed' && event.position > 0)) now.began = true;
  // Gone back from the end and playing on: the opening has more to say, and its stop is told again.
  if (now.ended && (event.type === 'progress' || event.type === 'resumed')) now.ended = false;
  /** The last word about the opening, which the player waits for, but not for long. */
  const last = (failed = false) => {
    const told = report('report stop', () => api.reportStop(failed ? { ...state, Failed: true } : state)).then(() => {
      // Another stream of the same film took over: the viewer is still watching it.
      if (!event.replacedBy) jf.touch(event.key);
    });
    return Promise.race([told, wait(LAST_MS)]);
  };

  switch (event.type) {
    case 'started':
      void report('report start', () => api.reportStart(state));
      return;
    case 'progress':
      tick('report progress', () => api.reportProgress({ ...state, EventName: 'TimeUpdate' }));
      return;
    case 'track':
      void report('report track', () => api.reportProgress({ ...state, EventName: 'TimeUpdate' }));
      return;
    case 'paused':
      void report('report pause', () => api.reportProgress({ ...state, EventName: 'Pause' }));
      return;
    case 'resumed':
      void report('report resume', () => api.reportProgress({ ...state, EventName: 'Unpause' }));
      return;
    case 'failed':
      void recover(event.session, now);
      return;
    case 'ended':
      // The opening stays known until its `stopped`, which may come much later: only then is its number free.
      if (now.ended) return;
      now.ended = true;
      return last();
    case 'stopped':
      playing.delete(event.session);
      if (now.ended) return;
      // It never played: the stop is told, so that the server lets go of the stream, but not as where the viewer is.
      return last(!now.began);
  }
}
