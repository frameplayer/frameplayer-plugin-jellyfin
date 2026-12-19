// A server's items as the plugin's pages draw them: the pictures, the lines of a card, the facts of a title.
//
// Pure: everything here turns what the server said into what a tag is given, with `api` for a picture's address
// and `t` for the plugin's own words. Nothing is asked of the server here.

import { app, t } from '@frameplayer/plugin';
import type { Api } from '../jellyfin/api';
import type { Item, MediaSource, MediaStream, Person } from '../jellyfin/types';
import { cut, playerSince, toSeconds } from './util';

/** A fact's colour by meaning, as `fp-card` takes it. */
export type Tone = 'normal' | 'muted' | 'accent' | 'ok' | 'warn' | 'error';
export interface Mark {
  text: string;
  tone?: Tone;
  /** An icon of the player before the text. */
  icon?: 'star';
  /** The plugin's own drawing in the place of `icon`, in a 24 by 24 box: filled shapes in colours of their own. */
  glyph?: readonly { d: string; fill?: string }[];
  /** What the icon stands for, under the pointer and for a screen reader. */
  label?: string;
}
/** A fact of a title's page: a text, or a mark as a card's. */
export type Fact = string | Mark;

/** What an `fp-card` is given for an item: spread it, `<fp-card {...card} onpress={…} />`. */
export interface CardProps {
  /** The item's id: the player brings the viewer back to the card by it. */
  id: string;
  title: string;
  subtitle?: string;
  image?: string;
  progress?: number;
  watched?: boolean;
  badge?: string;
  /** Pictures of the page the card opens, for the player to fetch while the card is in sight. */
  prefetch?: string[];
  corner?: string;
  cornertone?: Tone;
  marks?: Mark[];
}

/**
 * How a card is drawn: `poster` (2:3, in a grid or a shelf of posters), `wide` (a frame or a backdrop, 16:9),
 * `continued` (wide, with the artwork that carries the title, as "Continue watching" shows it).
 */
export type CardShape = 'poster' | 'wide' | 'continued';

const PLAYABLE = new Set(['Movie', 'Episode', 'Video', 'MusicVideo', 'Trailer']);
/** Something that plays, rather than a page of other things. */
export const isPlayable = (item: Item): boolean => PLAYABLE.has(String(item.Type));

/** How far an item is watched, 0 to 1; undefined where there is nothing to draw. */
export function progress(item: Item): number | undefined {
  const percent = item.UserData?.PlayedPercentage;
  return typeof percent === 'number' && percent > 0 && percent < 100 ? percent / 100 : undefined;
}

/** Where the viewer stopped, by the server: seconds, 0 for nothing. */
export const stoppedAt = (item: Item): number => toSeconds(item.UserData?.PlaybackPositionTicks);

/** "S2 E5", for an episode that knows both. */
export function episodeCode(item: Item): string {
  const s = item.ParentIndexNumber;
  const e = item.IndexNumber;
  if (typeof e !== 'number') return '';
  return typeof s === 'number' ? `S${s} E${e}` : `E${e}`;
}

/** "1 h 42 min", "42 min": a running time for a line of facts. */
export function runtime(ticks: unknown): string {
  const minutes = Math.round(toSeconds(ticks) / 60);
  if (minutes <= 0) return '';
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (!h) return t('time.minutes', { m });
  return m ? t('time.hours_minutes', { h, m }) : t('time.hours', { h });
}

/** A picture for an item: `wide` a frame or a backdrop (16:9), else its poster (2:3). */
export function picture(api: Api, item: Item, wide = false): string | undefined {
  const tags = item.ImageTags ?? {};
  if (wide) {
    if (item.Type === 'Episode' && tags.Primary) return api.image(item.Id, 'Primary', tags.Primary, 480);
    if (item.BackdropImageTags?.length) return api.image(item.Id, 'Backdrop', item.BackdropImageTags[0], 640);
    if (tags.Thumb) return api.image(item.Id, 'Thumb', tags.Thumb, 640);
    if (item.ParentBackdropItemId && item.ParentBackdropImageTags?.length) return api.image(item.ParentBackdropItemId, 'Backdrop', item.ParentBackdropImageTags[0], 640);
    if (item.ParentThumbItemId && item.ParentThumbImageTag) return api.image(item.ParentThumbItemId, 'Thumb', item.ParentThumbImageTag, 640);
    return api.image(item.Id, 'Primary', tags.Primary, 480);
  }
  if (item.Type === 'Episode' && item.SeriesId && item.SeriesPrimaryImageTag) return api.image(item.SeriesId, 'Primary', item.SeriesPrimaryImageTag, 320);
  return api.image(item.Id, 'Primary', tags.Primary, 320);
}

/** The wide picture across the top of a title's page: its own backdrop, an episode's series'. */
export function backdrop(api: Api, item: Item): string | undefined {
  if (item.BackdropImageTags?.length) return api.image(item.Id, 'Backdrop', item.BackdropImageTags[0], 1280);
  if (item.ParentBackdropItemId && item.ParentBackdropImageTags?.length) return api.image(item.ParentBackdropItemId, 'Backdrop', item.ParentBackdropImageTags[0], 1280);
  return undefined;
}

/**
 * The picture of a card of "Continue watching" and "Next up", chosen as Jellyfin's own client chooses it for
 * those rows: the artwork that carries the title (the item's thumb, then its series', then its parent's), then a
 * backdrop (an episode's is its series'), then whatever picture there is.
 */
export function thumb(api: Api, item: Item): string | undefined {
  const tags = item.ImageTags ?? {};
  if (tags.Thumb) return api.image(item.Id, 'Thumb', tags.Thumb, 640);
  if (item.SeriesId && item.SeriesThumbImageTag) return api.image(item.SeriesId, 'Thumb', item.SeriesThumbImageTag, 640);
  if (item.ParentThumbItemId && item.ParentThumbImageTag) return api.image(item.ParentThumbItemId, 'Thumb', item.ParentThumbImageTag, 640);
  if (item.BackdropImageTags?.length) return api.image(item.Id, 'Backdrop', item.BackdropImageTags[0], 640);
  if (item.Type === 'Episode' && item.ParentBackdropItemId && item.ParentBackdropImageTags?.length) {
    return api.image(item.ParentBackdropItemId, 'Backdrop', item.ParentBackdropImageTags[0], 640);
  }
  return picture(api, item, true);
}

/** A person's portrait. */
export const portrait = (api: Api, person: Person): string | undefined => api.image(person.Id, 'Primary', person.PrimaryImageTag, 240);

/** "2008 – 2013" for a series that ended, "2019 –" for one that goes on, the year for anything else. */
export function years(item: Item): string {
  if (!item.ProductionYear) return '';
  if (item.Type !== 'Series') return String(item.ProductionYear);
  const end = item.EndDate ? new Date(item.EndDate).getUTCFullYear() : undefined;
  if (item.Status === 'Continuing' || !end) return item.Status === 'Continuing' ? `${item.ProductionYear} –` : String(item.ProductionYear);
  return end === item.ProductionYear ? String(end) : `${item.ProductionYear} – ${end}`;
}

/** The two lines of a card: an episode is named by its series first. */
export function names(item: Item): { title: string; subtitle?: string } {
  if (item.Type === 'Episode') {
    return { title: cut(item.SeriesName || item.Name, 300) ?? '', subtitle: cut([episodeCode(item), item.Name].filter(Boolean).join(' · '), 300) };
  }
  return { title: cut(item.Name, 300) ?? '', subtitle: years(item) || undefined };
}

/** What plays as one line, for the player's title bar and its history. */
export function playTitle(item: Item): string {
  if (item.Type === 'Episode') return [item.SeriesName, episodeCode(item), item.Name].filter(Boolean).join(' — ');
  return item.ProductionYear ? `${item.Name} (${item.ProductionYear})` : item.Name || '';
}

/**
 * The critics' score is Rotten Tomatoes' (the server's `CriticRating`, from its metadata), and is told apart the way
 * theirs is, by a drawing of our own: a red tomato for a film most critics liked (60% and up), a green splash for
 * one they did not. Not their marks, which are theirs alone.
 */
const FRESH = [
  { d: 'M3.6 14.2a8.4 7.3 0 1 0 16.8 0a8.4 7.3 0 1 0-16.8 0z', fill: '#e5392d' },
  { d: 'M12 3.6l1.2 2.5 3.6-1-2.1 2.6 3 1.7-3.9.4L12 12.1l-1.8-2.3-3.9-.4 3-1.7-2.1-2.6 3.6 1z', fill: '#3f9d3c' },
];
// A splash: a round body, the lobes around it and the drops that flew off, one shape of many circles.
const ROTTEN = [
  {
    d: 'M5.7 12.6a6.3 6.3 0 1 0 12.6 0a6.3 6.3 0 1 0 -12.6 0zM3.7 8.6a2.6 2.6 0 1 0 5.2 0a2.6 2.6 0 1 0 -5.2 0zM14.7 8.2a2.9 2.9 0 1 0 5.8 0a2.9 2.9 0 1 0 -5.8 0zM16.2 15.6a2.4 2.4 0 1 0 4.8 0a2.4 2.4 0 1 0 -4.8 0zM10 19.2a2.6 2.6 0 1 0 5.2 0a2.6 2.6 0 1 0 -5.2 0zM3.1 16.2a2.8 2.8 0 1 0 5.6 0a2.8 2.8 0 1 0 -5.6 0zM10.1 5.2a1.9 1.9 0 1 0 3.8 0a1.9 1.9 0 1 0 -3.8 0zM20.1 11.6a1.2 1.2 0 1 0 2.4 0a1.2 1.2 0 1 0 -2.4 0zM1.5 12.4a1.1 1.1 0 1 0 2.2 0a1.1 1.1 0 1 0 -2.2 0zM7 21a1 1 0 1 0 2 0a1 1 0 1 0 -2 0z',
    fill: '#62a52b',
  },
];

/** A rating's colour, the way rating sites colour theirs. */
export const ratingTone = (rating: number): Tone => (rating >= 7 ? 'ok' : rating >= 5 ? 'warn' : 'error');

/** What a file's picture is, in the few letters a viewer chooses a version by: `4K`, `1080p`, `HDR`, `DV`. */
export function quality(streams: readonly MediaStream[] | undefined): string[] {
  const video = streams?.find((s) => s.Type === 'Video');
  if (!video) return [];
  const out: string[] = [];
  const w = video.Width ?? 0;
  const h = video.Height ?? 0;
  if (w >= 3800 || h >= 2100) out.push('4K');
  else if (w >= 1900 || h >= 1000) out.push('1080p');
  else if (w >= 1260 || h >= 700) out.push('720p');
  else if (h > 0) out.push('SD');
  const range = String(video.VideoRangeType ?? '');
  if (range.startsWith('DOVI')) out.push('DV');
  else if (range && range !== 'SDR' && range !== 'Unknown') out.push('HDR');
  return out;
}

/** A picture better than Full HD, in the few letters a badge over the picture's corner has room for: `4K`, `4K HDR`. */
function betterPicture(item: Item): string | undefined {
  const better = quality(item.MediaStreams ?? item.MediaSources?.[0]?.MediaStreams).filter((q) => q === '4K' || q === 'HDR' || q === 'DV');
  return better.length ? better.join(' ') : undefined;
}

/** What an `fp-card` is given for an item. */
export function cardOf(api: Api, item: Item, shape: CardShape = 'poster'): CardProps {
  const unwatched = item.UserData?.UnplayedItemCount ?? 0;
  const image = shape === 'continued' ? thumb(api, item) : picture(api, item, shape === 'wide');
  // What the page it opens draws and the card does not: its poster, its backdrop.
  const ahead = [picture(api, item), backdrop(api, item)].filter((address): address is string => !!address && address !== image);
  const rating = item.CommunityRating;
  const rated = typeof rating === 'number' && rating > 0 && item.Type !== 'Episode';
  return {
    id: item.Id,
    ...names(item),
    image,
    prefetch: ahead.length ? ahead : undefined,
    progress: progress(item),
    watched: item.UserData?.Played === true || undefined,
    // A series' or a collection's unwatched ones, counted; a film's picture when it is better than Full HD, over
    // the picture's other corner as the rating is over its own, rather than a coloured word before the year.
    badge: (item.Type === 'Series' || item.Type === 'BoxSet') && unwatched > 0 ? String(unwatched) : betterPicture(item),
    corner: rated ? rating.toFixed(1) : undefined,
    cornertone: rated ? ratingTone(rating) : undefined,
  };
}

/** An episode as a row of its season's list. */
export function episodeRow(api: Api, episode: Item): CardProps & { text?: string } {
  return {
    id: episode.Id,
    title: cut(typeof episode.IndexNumber === 'number' ? `${episode.IndexNumber}. ${episode.Name || ''}` : episode.Name, 300) ?? '',
    subtitle: runtime(episode.RunTimeTicks) || undefined,
    text: cut(episode.Overview, 600),
    image: picture(api, episode, true),
    progress: progress(episode),
    watched: episode.UserData?.Played === true || undefined,
  };
}

/**
 * The facts of a title, each one part of a line the player draws with a dot between them: the years, the genres as
 * one fact, the running time, the age rating, the ratings, what the picture is.
 */
export function facts(item: Item): Fact[] {
  // A player before 2.0.0-beta.104 leaves a mark out of the line: there the ratings are said as texts. One before
  // 2.0.0-beta.110 draws no shapes in colour: there the critics' score is a word, coloured by what it means.
  const marks = playerSince(app.version, 104);
  const drawn = playerSince(app.version, 110);
  const out: Fact[] = [];
  const when = years(item);
  if (when) out.push(when);
  const genres = (item.Genres ?? []).slice(0, 3);
  if (genres.length) out.push(genres.join(t('list.separator')));
  const length = runtime(item.RunTimeTicks);
  if (length) out.push(length);
  // What the file is, beside how long it is: the facts of the film first, then whom it is for and how it is rated.
  const picture = quality(item.MediaSources?.[0]?.MediaStreams);
  if (picture.length) out.push(picture.join(' '));
  if (item.OfficialRating) out.push(item.OfficialRating);
  if (typeof item.CommunityRating === 'number' && item.CommunityRating > 0) {
    const rating = item.CommunityRating.toFixed(1);
    // The player's star, yellow.
    out.push(marks ? { text: rating, icon: 'star', label: t('fact.rating') } : `★ ${rating}`);
  }
  if (typeof item.CriticRating === 'number') {
    const n = Math.round(item.CriticRating);
    const fresh = n >= 60;
    // Its source drawn in colour, and named under the pointer, as the star's is; the number stays a score among the others.
    if (drawn) out.push({ text: `${n}%`, glyph: fresh ? FRESH : ROTTEN, label: t('fact.critics_name') });
    else out.push(marks ? { text: t('fact.critics', { n }), tone: fresh ? 'ok' : 'error' } : t('fact.critics', { n }));
  }
  return out.slice(0, 12).map((fact) => (typeof fact === 'string' ? cut(fact, 80)! : { ...fact, text: cut(fact.text, 80)! }));
}

/** A title's tagline in the quotation marks of the viewer's language; one that came quoted is left as it is. */
function tagline(item: Item): string | undefined {
  const text = item.Taglines?.[0]?.trim();
  if (!text) return undefined;
  return /^["'“«„「『]/.test(text) ? text : t('title.tagline', { text });
}

/**
 * The description of a title, as long as its page takes: its tagline first, in quotation marks, a paragraph of its
 * own. The player draws the break without an empty line, so the marks are what tells the tagline from the plot.
 */
export const overview = (item: Item): string | undefined => cut([tagline(item), item.Overview].filter(Boolean).join('\n\n'), 4000);

/** The name over a title's page: an episode's page is named by its series, as its card is. */
export const pageName = (item: Item): string => names(item).title;

/** "1 h 50 min" still to watch of a title the viewer stopped in; empty when there is nothing to say. */
export function remaining(item: Item): string {
  const left = toSeconds(item.RunTimeTicks) - stoppedAt(item);
  return stoppedAt(item) > 0 && left > 0 ? runtime(left * 10_000_000) : '';
}

/** The second name of a title over its page: an episode's code and name, a film's original name. */
export function secondName(item: Item): string | undefined {
  if (item.Type === 'Episode') return cut([episodeCode(item), item.Name].filter(Boolean).join(' · '), 300);
  return item.OriginalTitle && item.OriginalTitle !== item.Name ? cut(item.OriginalTitle, 300) : undefined;
}

/** The season a series' page opens on: the one asked for, else the first with something unwatched, else the first. */
export function pickSeason(seasons: readonly Item[], wanted?: string): Item | undefined {
  return (
    seasons.find((s) => s.Id === wanted) ??
    seasons.find((s) => (s.UserData?.UnplayedItemCount ?? 0) > 0 && s.IndexNumber !== 0) ??
    seasons.find((s) => s.IndexNumber !== 0) ??
    seasons[0]
  );
}

/** A stream's name in a picker: the server's own wording, which already names language and codec. */
export const streamName = (stream: MediaStream): string => stream.DisplayTitle || stream.Title || stream.Language || `#${stream.Index}`;

/** A version's name in a picker: the server's, with what its picture is. */
export function sourceName(source: MediaSource): string {
  const what = quality(source.MediaStreams).join(' ');
  const name = source.Name || '';
  return name && what && !name.includes(what.split(' ')[0]) ? `${name} · ${what}` : name || what || source.Id;
}

/** The people of a title in the order a page shows them: the cast first, then who made it. */
export function cast(item: Item, limit = 20): Person[] {
  const people = item.People ?? [];
  const actors = people.filter((p) => p.Type === 'Actor' || p.Type === 'GuestStar');
  const makers = people.filter((p) => p.Type === 'Director' || p.Type === 'Writer');
  return [...makers.filter((p) => p.Type === 'Director'), ...actors, ...makers.filter((p) => p.Type === 'Writer')].slice(0, limit);
}

/** What a card showed of an item, for the page it opens to draw while it asks the server: see `Seen`. */
export function seenOf(api: Api, item: Item): { title: string; image?: string } {
  return { title: pageName(item), image: picture(api, item) };
}
