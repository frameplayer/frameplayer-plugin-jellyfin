// The Jellyfin server, as the plugin talks to it: one function per thing asked.
//
// Every request goes through the player's `fetch`, to the one address the viewer allowed, with the
// `Authorization: MediaBrowser …` header Jellyfin identifies a client by. The token is in that header and nowhere
// else of the plugin's making: never in an address, which is what ends up in logs.

import manifest from '../../plugin.json';
import { query, type QueryValue } from '../lib/util';
import type { AuthResult, Item, Items, MediaSegment, MediaSource, PlaybackInfo, PlayState, PublicInfo, UserData } from './types';

export const CLIENT = 'Frame Player';
/** The plugin's version, as the server's list of devices shows it. */
export const VERSION: string = manifest.version;

/** Where the server is and who asks. `userId` once signed in. */
export interface Account {
  /** The address, with its path when the server is under one, no slash at the end. */
  server: string;
  deviceId: string;
  userId?: string;
  /** The server's version, "10.10.3", when it said. */
  version?: string;
}

export class Unauthorized extends Error {
  constructor() {
    super('unauthorized');
    this.name = 'Unauthorized';
  }
}

export class ServerError extends Error {
  status: number;
  constructor(status: number) {
    super(`the server answered ${status}`);
    this.name = 'ServerError';
    this.status = status;
  }
}

/** The header that says who is asking; with a token once there is one. */
export function authorization(account: Account, token?: string | null): string {
  const parts = [`Client="${CLIENT}"`, `Device="${CLIENT}"`, `DeviceId="${account.deviceId}"`, `Version="${VERSION}"`];
  if (token) parts.push(`Token="${token}"`);
  return `MediaBrowser ${parts.join(', ')}`;
}

/** What a card needs of an item, asked for by name so the server sends no more. */
const CARD_FIELDS = 'PrimaryImageAspectRatio,ProductionYear,Overview,CommunityRating,OfficialRating,Genres,MediaStreams,ChildCount,RecursiveItemCount';
/** What a title's page needs on top. */
const PAGE_FIELDS = `${CARD_FIELDS},People,Chapters,MediaSources,Taglines,Studios,OriginalTitle,ProviderIds`;
const CARD_IMAGES = 'Primary,Backdrop,Thumb';

export type SortBy = 'SortName' | 'DateCreated' | 'DateLastContentAdded' | 'PremiereDate' | 'CommunityRating' | 'DatePlayed' | 'Random' | 'Runtime';

/** One page of a library, as the viewer asked to see it. */
export interface Listing {
  parentId?: string;
  start?: number;
  limit?: number;
  /** `Movie,Series` unless said; '' for whatever the folder holds. */
  kinds?: string;
  sortBy?: SortBy;
  descending?: boolean;
  unplayed?: boolean;
  favorite?: boolean;
  /** A genre by its name. */
  genre?: string;
  personId?: string;
  /** Through the folders under `parentId`; `true` unless said. */
  recursive?: boolean;
}

export type Api = ReturnType<typeof connect>;

/** A connection to one server as one user; `token` null before sign-in. */
export function connect(account: Account, token: string | null) {
  const headers = (): Record<string, string> => ({ Authorization: authorization(account, token), Accept: 'application/json' });
  const uid = () => account.userId;

  async function call<T>(method: string, path: string, params?: Record<string, QueryValue>, body?: unknown): Promise<T> {
    const answer = await fetch(account.server + path + query(params ?? {}), {
      method,
      headers: body === undefined ? headers() : { ...headers(), 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    // Every answer is read whole: one left unread counts against the plugin's memory.
    const text = await answer.text();
    if (answer.status === 401) throw new Unauthorized();
    if (!answer.ok) throw new ServerError(answer.status);
    if (answer.status === 204 || !text) return null as T;
    try {
      return JSON.parse(text) as T;
    } catch {
      return null as T;
    }
  }

  const get = <T>(path: string, params?: Record<string, QueryValue>) => call<T>('GET', path, params);
  const post = <T>(path: string, body?: unknown, params?: Record<string, QueryValue>) => call<T>('POST', path, params, body ?? {});

  // Servers before 10.9 have some things under the user's own path. Which way is the server's is read from its
  // version, never from a refusal: a film that is gone answers 404 on both.
  // An unknown version is a new server: `''.split('.')` is `['']`, which made 0 of it, and the old paths.
  const named = /^\d+\.\d+/.test(String(account.version ?? ''));
  const [major, minor] = named ? String(account.version).split('.').map(Number) : [99, 0];
  const older = major < 10 || (major === 10 && minor < 9);
  function either<T>(method: string, path: string, legacy: string, params?: Record<string, QueryValue>): Promise<T> {
    const body = method === 'GET' || method === 'DELETE' ? undefined : {};
    return older ? call<T>(method, `/Users/${uid()}${legacy}`, params, body) : call<T>(method, path, { userId: uid(), ...params }, body);
  }

  const card = { fields: CARD_FIELDS, enableImageTypes: CARD_IMAGES, enableUserData: true, imageTypeLimit: 1 };

  return {
    account,

    // ---- Who ----

    /** Who the server is; asked before anything else, without a token. */
    info: () => get<PublicInfo>('/System/Info/Public'),
    login: (username: string, password: string) => post<AuthResult>('/Users/AuthenticateByName', { Username: username, Pw: password }),
    logout: () => post<null>('/Sessions/Logout'),
    quickConnectEnabled: () => get<boolean>('/QuickConnect/Enabled'),
    /** Asked with POST since 10.9, with GET before it. */
    quickConnectStart: () => (older ? get : post)<{ Secret?: string; Code?: string }>('/QuickConnect/Initiate'),
    quickConnectState: (secret: string) => get<{ Authenticated?: boolean }>('/QuickConnect/Connect', { secret }),
    /**
     * The page of the server where a signed-in viewer enters a code. Since 10.9 it takes the code from its address, after
     * the `#`, which a browser does not send; before it the page only has the field.
     */
    quickConnectPage: (code: string) =>
      account.server + (older ? '/web/index.html#!/mypreferencesquickconnect.html' : `/web/#/quickconnect?code=${encodeURIComponent(code)}`),
    quickConnectFinish: (secret: string) => post<AuthResult>('/Users/AuthenticateWithQuickConnect', { Secret: secret }),

    // ---- Lists ----

    libraries: () => either<Items>('GET', '/UserViews', '/Views'),
    resume: (limit = 16) => either<Items>('GET', '/UserItems/Resume', '/Items/Resume', { limit, mediaTypes: 'Video', ...card }),
    /** `resumable` false: without the episode that is under way, which "continue watching" has. */
    nextUp: (limit = 16, seriesId?: string, resumable = true) => get<Items>('/Shows/NextUp', { userId: uid(), limit, seriesId, enableResumable: resumable, ...card }),
    latest: (parentId: string, limit = 16) => either<Item[]>('GET', '/Items/Latest', '/Items/Latest', { parentId, limit, ...card }),

    items({ parentId, start = 0, limit = 60, kinds = 'Movie,Series', sortBy = 'SortName', descending = false, unplayed, favorite, genre, personId, recursive = true }: Listing) {
      const filters = [unplayed && 'IsUnplayed', favorite && 'IsFavorite'].filter(Boolean) as string[];
      // The newest of a library: a series by its newest episode, a film by the day it was added.
      const by = sortBy === 'SortName' ? ['SortName'] : sortBy === 'DateCreated' ? ['DateLastContentAdded', 'DateCreated', 'SortName'] : [sortBy, 'SortName'];
      // The name only breaks ties, so it runs forward whichever way the rest does.
      const order = by.map((name) => (name === 'SortName' && sortBy !== 'SortName' ? 'Ascending' : descending ? 'Descending' : 'Ascending'));
      return get<Items>('/Items', {
        userId: uid(), parentId, startIndex: start, limit, includeItemTypes: kinds, recursive,
        sortBy: by, sortOrder: order, filters, genres: genre, personIds: personId, ...card,
      });
    },
    /** The genres there are under a library. */
    genres: (parentId: string) => get<Items>('/Genres', { userId: uid(), parentId, sortBy: 'SortName', enableImages: false, enableTotalRecordCount: false }),
    search: (term: string, limit = 60) => get<Items>('/Items', { userId: uid(), searchTerm: term, limit, includeItemTypes: 'Movie,Series,Episode,BoxSet', recursive: true, ...card }),
    people: (term: string, limit = 12) => get<Items>('/Persons', { userId: uid(), searchTerm: term, limit, enableImageTypes: 'Primary' }),
    similar: (id: string, limit = 12) => get<Items>(`/Items/${id}/Similar`, { userId: uid(), limit, ...card }),

    // ---- One title ----

    item: (id: string) => either<Item>('GET', `/Items/${id}`, `/Items/${id}`, { fields: PAGE_FIELDS }),
    /** A person, as the server knows them: who they are (`Overview`), born (`PremiereDate`) where (`ProductionLocations`). */
    person: (id: string) => either<Item>('GET', `/Items/${id}`, `/Items/${id}`, { fields: 'Overview,ProductionLocations' }),
    seasons: (seriesId: string) => get<Items>(`/Shows/${seriesId}/Seasons`, { userId: uid(), enableUserData: true, fields: 'ChildCount' }),
    /** A season's episodes, or with no season every episode of the series, in its order. */
    episodes: (seriesId: string, seasonId?: string, fields = 'Overview,MediaStreams,CommunityRating') =>
      // Without the ones the server only knows of: nothing of them plays.
      get<Items>(`/Shows/${seriesId}/Episodes`, { userId: uid(), seasonId, fields, isMissing: false, enableUserData: true, enableImageTypes: 'Primary,Thumb', imageTypeLimit: 1 }),
    /** These items as cards: the ones a mark was set on, for a list that is not read again whole. */
    cards: (ids: string[]) => get<Items>('/Items', { userId: uid(), ids, ...card }),
    /** These items' numbers in the public catalogs, and nothing else of them. */
    numbers: (ids: string[]) => get<Items>('/Items', { userId: uid(), ids, fields: 'ProviderIds', enableImages: false, enableUserData: false }),
    /** Where the opening and the credits are, where the server knows (10.10 and later, with a plugin that finds them). */
    segments: (id: string) => get<{ Items?: MediaSegment[] }>(`/MediaSegments/${id}`),

    // ---- The viewer's marks ----

    setPlayed: (id: string, played: boolean) => either<UserData>(played ? 'POST' : 'DELETE', `/UserPlayedItems/${id}`, `/PlayedItems/${id}`),
    setFavorite: (id: string, favorite: boolean) => either<UserData>(favorite ? 'POST' : 'DELETE', `/UserFavoriteItems/${id}`, `/FavoriteItems/${id}`),

    // ---- Playing ----

    /** What the server would send of this item to a player that decodes `profile`. */
    playbackInfo: (id: string, profile: unknown, options: Record<string, unknown>) =>
      post<PlaybackInfo>(
        `/Items/${id}/PlaybackInfo`,
        { UserId: uid(), DeviceProfile: profile, EnableDirectPlay: true, EnableDirectStream: true, EnableTranscoding: true, AllowVideoStreamCopy: true, AllowAudioStreamCopy: true, AutoOpenLiveStream: true, ...options },
        { userId: uid() },
      ),
    reportStart: (state: PlayState) => post<null>('/Sessions/Playing', state),
    reportProgress: (state: PlayState) => post<null>('/Sessions/Playing/Progress', state),
    reportStop: (state: PlayState) => post<null>('/Sessions/Playing/Stopped', state),

    // ---- Addresses the player loads by itself ----

    /** A picture of an item. No token: the server gives pictures by id and tag. */
    image(id: string | undefined, kind: string, tag: string | undefined, width: number): string | undefined {
      if (!id || !tag) return undefined;
      return `${account.server}/Items/${id}/Images/${kind}${query({ tag, maxWidth: width, quality: 90 })}`;
    },
    /** The file itself, as it is on the server. */
    fileUrl(id: string, source: MediaSource, playSessionId?: string): string {
      const container = (source.Container || 'mkv').split(',')[0];
      return `${account.server}/Videos/${id}/stream.${container}${query({ static: true, mediaSourceId: source.Id, deviceId: account.deviceId, playSessionId, tag: source.ETag })}`;
    },
    /**
     * A stream the server makes for this player: the address is the server's own, less the token it writes into
     * it. The header says who asks, and an address is what ends up in logs.
     */
    transcodeUrl: (source: MediaSource): string => account.server + String(source.TranscodingUrl).replace(/([?&])api_?key=[^&]*&?/gi, '$1').replace(/[?&]$/, ''),
    /** A subtitle track as a file of its own: one beside the film, or one the server takes out of it. */
    subtitleUrl: (id: string, sourceId: string, index: number, format: string): string => `${account.server}/Videos/${id}/${sourceId}/Subtitles/${index}/0/Stream.${format}`,
    /** What goes with the film's own requests. */
    streamHeaders: (): Record<string, string> => ({ Authorization: authorization(account, token) }),
  };
}
