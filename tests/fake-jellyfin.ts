// A pretend Jellyfin server for the offline tests: a `fetch` for `startPlugin({ fetch })` over a small library kept in
// memory. Its answers are shaped as a real server's are (looked at on 10.10 and later); what a test wants to know or
// to change is on the object `fakeJellyfin()` gives. Nothing here touches the network.

export const SERVER = 'http://192.168.1.20:8096';
export const SERVER_ID = 'server-1';
export const SERVER_NAME = 'Attic';
export const SERVER_VERSION = '10.10.3';
export const DEVICE_ID = 'device-1';
export const USER = { id: 'user-1', name: 'demo', password: 'open-sesame' } as const;

/** What the server knows of a person of the casts beside their name, as its web client shows on their page. */
export const PEOPLE: Record<string, { Overview: string; PremiereDate: string; EndDate?: string; ProductionLocations: string[] }> = {
  keaton: {
    Overview: 'An actor and director of silent comedies, known for his deadpan face.',
    PremiereDate: '1895-10-04T00:00:00.0000000Z',
    EndDate: '1966-02-01T00:00:00.0000000Z',
    ProductionLocations: ['Piqua, Kansas, USA'],
  },
};
export const TICKS = 10_000_000;

/** The library's ids, by what they are. */
export const ID = {
  movies: 'lib-movies',
  shows: 'lib-shows',
  collections: 'lib-collections',
  clips: 'lib-clips',
  music: 'lib-music',
  /** Two soundtracks, a subtitle track inside, a subtitle file beside it, chapters. */
  charade: 'charade',
  /** Two versions: `general` and `general4k`. */
  general: 'general',
  general4k: 'general-4k',
  /** Under way: stopped at ten minutes. */
  friday: 'friday',
  /** Watched. */
  goldRush: 'gold-rush',
  series: 'hillbillies',
  specials: 'season-0',
  season1: 'season-1',
  season2: 'season-2',
  special: 'special-1',
  /** Watched; the one with an opening and credits in `/MediaSegments`. */
  s1e1: 's1e1',
  s1e2: 's1e2',
  s2e1: 's2e1',
  s2e2: 's2e2',
  classics: 'classics',
  holidays: 'holidays',
  garden: 'garden',
  beach: 'beach',
  chaplin: 'chaplin',
  keaton: 'keaton',
} as const;

interface Stream {
  Index: number;
  Type: 'Video' | 'Audio' | 'Subtitle';
  Codec: string;
  Language?: string;
  DisplayTitle: string;
  Title?: string;
  IsDefault: boolean;
  IsForced: boolean;
  IsExternal: boolean;
  IsTextSubtitleStream: boolean;
  SupportsExternalStream: boolean;
  Width?: number;
  Height?: number;
  VideoRangeType?: string;
}

interface Source {
  Id: string;
  Name: string;
  Container: string;
  Bitrate: number;
  ETag: string;
  RunTimeTicks: number;
  MediaStreams: Stream[];
}

interface Person {
  Id: string;
  Name: string;
  Role?: string;
  Type: string;
  PrimaryImageTag?: string;
}

interface Entry {
  Id: string;
  Name: string;
  Type: string;
  ParentId?: string;
  CollectionType?: string;
  ProductionYear?: number;
  PremiereDate?: string;
  EndDate?: string;
  Status?: string;
  RunTimeTicks?: number;
  Genres?: string[];
  CommunityRating?: number;
  CriticRating?: number;
  /** Its tagline: only in the full answer about it. */
  tagline?: string;
  OfficialRating?: string;
  Overview?: string;
  DateCreated: string;
  IndexNumber?: number;
  ParentIndexNumber?: number;
  SeriesId?: string;
  SeasonId?: string;
  ProviderIds?: Record<string, string>;
  // What only the item's own answer or another endpoint says.
  sources?: Source[];
  chapters?: { StartPositionTicks: number; Name: string }[];
  people?: Person[];
  /** A collection's titles: linked, not held in its folder. */
  holds?: string[];
  segments?: { Type: string; StartTicks: number; EndTicks: number }[];
}

/** What the server keeps of the viewer about one item. */
export interface Mark {
  PlaybackPositionTicks: number;
  PlayCount: number;
  IsFavorite: boolean;
  Played: boolean;
  LastPlayedDate?: string;
}

/** One request as the server got it. `n` and `answered` count arrivals and answers on one clock, to compare their order. */
export interface Sent {
  n: number;
  method: string;
  path: string;
  query: Record<string, string>;
  body: any;
  authorization: string;
  /** The token in the Authorization header, '' without one. */
  token: string;
  /** 0 for a request that failed as the network does. */
  status?: number;
  answered?: number;
}

const PLAYABLE = new Set(['Movie', 'Episode', 'Video']);

const flags = { IsDefault: false, IsForced: false, IsExternal: false, IsTextSubtitleStream: false, SupportsExternalStream: false };
const video = (Index: number, Width: number, Height: number): Stream => ({
  ...flags, Index, Type: 'Video', Codec: 'h264', DisplayTitle: `${Height}p H264 SDR`, Width, Height, VideoRangeType: 'SDR',
});
const audio = (Index: number, Language: string, Title: string, IsDefault = false): Stream => ({
  ...flags, Index, Type: 'Audio', Codec: 'aac', Language, Title, DisplayTitle: `${Title} - AAC - Stereo${IsDefault ? ' - Default' : ''}`, IsDefault,
});
const subtitle = (Index: number, Language: string, Title: string, IsExternal = false): Stream => ({
  ...flags, Index, Type: 'Subtitle', Codec: 'subrip', Language, DisplayTitle: `${Title} - SUBRIP${IsExternal ? ' - External' : ''}`,
  IsExternal, IsTextSubtitleStream: true, SupportsExternalStream: true,
});

function library(extraFilms: number): Entry[] {
  const entries: Entry[] = [];
  // Each item a day newer than the one before it: "latest" has an order.
  const add = (entry: Omit<Entry, 'DateCreated'>): Entry => {
    const made = { ...entry, DateCreated: new Date(Date.UTC(2026, 0, 1 + entries.length)).toISOString() };
    entries.push(made);
    return made;
  };
  const source = (Id: string, Name: string, seconds: number, Bitrate: number, MediaStreams: Stream[]): Source => ({
    Id, Name, Container: 'mkv', Bitrate, ETag: `etag-${Id}`, RunTimeTicks: seconds * TICKS, MediaStreams,
  });
  const plain = (Id: string, Name: string, seconds: number, Bitrate = 4_000_000) =>
    source(Id, Name, seconds, Bitrate, [video(0, 1920, 1080), audio(1, 'eng', 'English', true)]);
  const film = (Id: string, Name: string, year: number, seconds: number, more: Partial<Entry>) =>
    add({
      Id, Name, Type: 'Movie', ParentId: ID.movies, ProductionYear: year, PremiereDate: `${year}-06-01T00:00:00.0000000Z`,
      RunTimeTicks: seconds * TICKS, OfficialRating: 'NR', Overview: `About ${Name}.`, sources: [plain(Id, Name, seconds)], ...more,
    });

  add({ Id: ID.movies, Name: 'Movies', Type: 'CollectionFolder', CollectionType: 'movies' });
  add({ Id: ID.shows, Name: 'Shows', Type: 'CollectionFolder', CollectionType: 'tvshows' });
  add({ Id: ID.collections, Name: 'Collections', Type: 'CollectionFolder', CollectionType: 'boxsets' });
  // A library of mixed content says no type at all.
  add({ Id: ID.clips, Name: 'Clips', Type: 'CollectionFolder' });
  add({ Id: ID.music, Name: 'Music', Type: 'CollectionFolder', CollectionType: 'music' });

  film(ID.charade, 'Charade', 1963, 4200, {
    ProviderIds: { Imdb: 'tt0056923', Tmdb: '4808' },
    Genres: ['Comedy', 'Mystery'],
    CommunityRating: 7.7,
    // The tracks are not in the order the player counts them in: a subtitle track first, the soundtracks at 2 and 3.
    sources: [source(ID.charade, 'Charade', 4200, 4_000_000, [
      video(0, 1920, 1080), subtitle(1, 'eng', 'English'), audio(2, 'eng', 'English', true), audio(3, 'rus', 'Russian'),
      subtitle(4, 'rus', 'Russian', true),
    ])],
    chapters: [0, 1400, 2800].map((seconds, i) => ({ StartPositionTicks: seconds * TICKS, Name: `Part ${i + 1}` })),
    people: [
      { Id: 'grant', Name: 'Cary Grant', Role: 'Peter Joshua', Type: 'Actor', PrimaryImageTag: 'portrait-grant' },
      { Id: 'hepburn', Name: 'Audrey Hepburn', Role: 'Regina Lampert', Type: 'Actor', PrimaryImageTag: 'portrait-hepburn' },
      { Id: 'donen', Name: 'Stanley Donen', Type: 'Director', PrimaryImageTag: 'portrait-donen' },
    ],
  });
  film(ID.general, 'The General', 1926, 4500, {
    Genres: ['Action', 'Comedy'],
    CommunityRating: 8.1,
    sources: [
      plain(ID.general, 'The General', 4500, 8_000_000),
      source(ID.general4k, 'Restored', 4500, 30_000_000, [video(0, 3840, 2160), audio(1, 'eng', 'English', true)]),
    ],
    // The same person twice, as a server lists somebody who directed a film and played in it.
    people: [
      { Id: ID.keaton, Name: 'Buster Keaton', Role: 'Johnnie Gray', Type: 'Actor', PrimaryImageTag: 'portrait-keaton' },
      { Id: ID.keaton, Name: 'Buster Keaton', Type: 'Director', PrimaryImageTag: 'portrait-keaton' },
    ],
  });
  film(ID.friday, 'His Girl Friday', 1940, 5520, {
    Genres: ['Comedy', 'Romance'],
    CommunityRating: 6.4, CriticRating: 99, tagline: 'She learned about men from him!',
    // No portrait: the search leaves him out.
    people: [{ Id: 'lane', Name: 'Charles Lane', Role: 'Endicott', Type: 'Actor' }],
  });
  film(ID.goldRush, 'The Gold Rush', 1925, 5700, {
    Genres: ['Adventure', 'Comedy'],
    // Not what the critics said of it: a score under 60 for the tests to draw.
    CommunityRating: 7.9, CriticRating: 45,
    people: [{ Id: ID.chaplin, Name: 'Charlie Chaplin', Role: 'The Lone Prospector', Type: 'Actor', PrimaryImageTag: 'portrait-chaplin' }],
  });
  for (let i = 1; i <= extraFilms; i++) {
    const n = String(i).padStart(2, '0');
    film(`reel-${n}`, `Reel ${n}`, 1950, 600, { Genres: ['Drama'], CommunityRating: 5 });
  }

  add({
    Id: ID.series, Name: 'The Beverly Hillbillies', Type: 'Series', ProviderIds: { Imdb: 'tt0055662', Tmdb: '1930', Tvdb: '71471' }, ParentId: ID.shows, ProductionYear: 1962, Status: 'Ended',
    PremiereDate: '1962-09-26T00:00:00.0000000Z', EndDate: '1971-03-23T00:00:00.0000000Z', Genres: ['Comedy'], CommunityRating: 6.9,
    OfficialRating: 'TV-G', Overview: 'A family strikes oil.',
    people: [{ Id: 'ebsen', Name: 'Buddy Ebsen', Role: 'Jed Clampett', Type: 'Actor', PrimaryImageTag: 'portrait-ebsen' }],
  });
  const season = (Id: string, Name: string, IndexNumber: number) =>
    add({ Id, Name, Type: 'Season', ParentId: ID.series, SeriesId: ID.series, IndexNumber, ProductionYear: 1962 });
  const episode = (Id: string, Name: string, SeasonId: string, ParentIndexNumber: number, IndexNumber: number, more: Partial<Entry> = {}) =>
    add({
      Id, Name, Type: 'Episode', ParentId: SeasonId, SeriesId: ID.series, SeasonId, ParentIndexNumber, IndexNumber, ProductionYear: 1962,
      RunTimeTicks: 1560 * TICKS, Overview: `In this one: ${Name}.`, sources: [plain(Id, Name, 1560, 2_000_000)], ...more,
    });
  season(ID.specials, 'Specials', 0);
  season(ID.season1, 'Season 1', 1);
  season(ID.season2, 'Season 2', 2);
  episode(ID.special, 'Behind the Scenes', ID.specials, 0, 1);
  episode(ID.s1e1, 'The Clampetts Strike Oil', ID.season1, 1, 1, {
    segments: [
      { Type: 'Recap', StartTicks: 0, EndTicks: 20 * TICKS },
      { Type: 'Intro', StartTicks: 30 * TICKS, EndTicks: 90 * TICKS },
      { Type: 'Outro', StartTicks: 1500 * TICKS, EndTicks: 1560 * TICKS },
    ],
  });
  episode(ID.s1e2, 'Getting Settled', ID.season1, 1, 2);
  episode(ID.s2e1, 'Jed Gets the Misery', ID.season2, 2, 1);
  episode(ID.s2e2, 'Hair-Raising Holiday', ID.season2, 2, 2);

  const held = [ID.general, ID.goldRush];
  add({ Id: ID.classics, Name: 'Silent Classics', Type: 'BoxSet', ParentId: ID.collections, Overview: 'Before sound.', holds: held });

  add({ Id: ID.holidays, Name: 'Holidays', Type: 'Folder', ParentId: ID.clips });
  const clip = (Id: string, Name: string, ParentId: string, seconds: number) =>
    add({ Id, Name, Type: 'Video', ParentId, RunTimeTicks: seconds * TICKS, sources: [plain(Id, Name, seconds, 1_000_000)] });
  clip(ID.garden, 'Garden', ID.clips, 120);
  clip(ID.beach, 'Beach', ID.holidays, 90);
  return entries;
}

export type Fake = ReturnType<typeof fakeJellyfin>;

/**
 * A server with one user (`USER`), a library (`ID`) and nobody signed in. `films` adds that many plain films to
 * "Movies"; `quickConnect: false` is a server with Quick Connect switched off.
 */
export function fakeJellyfin(options: { films?: number; quickConnect?: boolean; version?: string } = {}) {
  const version = options.version ?? SERVER_VERSION;
  const entries = library(options.films ?? 0);
  const byId = new Map(entries.map((e) => [e.Id, e]));
  const requests: Sent[] = [];
  /** Tokens the server accepts, with the user each is for. */
  const tokens = new Map<string, string>();
  const marks = new Map<string, Mark>();
  const quick = new Map<string, { code: string; authenticated: boolean }>();
  const noStream = new Set<string>();
  let ticks = 0;
  let issued = 0;
  let plays = 0;
  let codes = 0;
  let clock = Date.UTC(2026, 5, 1);
  let broken: { how: 'network' | number; only?: RegExp } | null = null;
  const slowed: { only: RegExp; ms: number }[] = [];

  /** A minute later each time: every date the server writes is a new one, and the same in every run. */
  const now = () => new Date((clock += 60_000)).toISOString();
  const markOf = (id: string): Mark => {
    let mark = marks.get(id);
    if (!mark) marks.set(id, (mark = { PlaybackPositionTicks: 0, PlayCount: 0, IsFavorite: false, Played: false }));
    return mark;
  };

  const kids = (id: string): Entry[] => {
    const holds = byId.get(id)?.holds;
    return holds ? holds.map((h) => byId.get(h)!) : entries.filter((e) => e.ParentId === id);
  };
  const under = (id: string): Entry[] => kids(id).flatMap((k) => [k, ...under(k.Id)]);
  const episodesOf = (seriesId: string) =>
    entries
      .filter((e) => e.Type === 'Episode' && e.SeriesId === seriesId)
      .sort((a, b) => a.ParentIndexNumber! - b.ParentIndexNumber! || a.IndexNumber! - b.IndexNumber!);

  function setPlayed(id: string, played: boolean): void {
    const entry = byId.get(id);
    if (!entry) return;
    const all = PLAYABLE.has(entry.Type) ? [entry] : under(id).filter((e) => PLAYABLE.has(e.Type));
    for (const one of all) {
      const mark = played ? { Played: true, PlayCount: 1, LastPlayedDate: now() } : { Played: false, PlayCount: 0 };
      Object.assign(markOf(one.Id), mark, { PlaybackPositionTicks: 0 });
    }
  }

  function userData(entry: Entry) {
    const own = markOf(entry.Id);
    const data: Record<string, unknown> = { ...own, Key: entry.Id, ItemId: entry.Id };
    if (PLAYABLE.has(entry.Type)) {
      if (own.PlaybackPositionTicks > 0 && entry.RunTimeTicks) data.PlayedPercentage = (own.PlaybackPositionTicks / entry.RunTimeTicks) * 100;
      return data;
    }
    const films = under(entry.Id).filter((e) => PLAYABLE.has(e.Type));
    if (!films.length) return data;
    const unplayed = films.filter((f) => !markOf(f.Id).Played).length;
    return { ...data, Played: unplayed === 0, UnplayedItemCount: unplayed, PlayedPercentage: (1 - unplayed / films.length) * 100 };
  }

  /** An item as a list has it; with `full` as its own answer does, versions, chapters and people too. */
  function dto(entry: Entry, full = false) {
    const { sources, chapters, people, holds: _, segments: __, tagline: ___, ...shown } = entry;
    const out: Record<string, unknown> = {
      ...shown,
      ServerId: SERVER_ID,
      IsFolder: !PLAYABLE.has(entry.Type),
      ImageTags: { Primary: `primary-${entry.Id}` },
      BackdropImageTags: entry.Type === 'Movie' || entry.Type === 'Series' ? [`backdrop-${entry.Id}`] : [],
      UserData: userData(entry),
    };
    if (PLAYABLE.has(entry.Type)) Object.assign(out, { MediaType: 'Video', MediaStreams: sources?.[0]?.MediaStreams });
    else out.ChildCount = kids(entry.Id).length;
    const series = entry.SeriesId ? byId.get(entry.SeriesId) : undefined;
    if (series) Object.assign(out, { SeriesName: series.Name, SeriesPrimaryImageTag: `primary-${series.Id}` });
    if (entry.SeasonId) out.SeasonName = byId.get(entry.SeasonId)?.Name;
    if (full) {
      Object.assign(out, {
        Chapters: chapters ?? [],
        People: people ?? [],
        Taglines: entry.tagline ? [entry.tagline] : [],
        Studios: [],
        ...(sources && { MediaSources: sources.map((s) => sourceDto(s, true)) }),
      });
    }
    return out;
  }

  const ownAudio = (source: Source) => source.MediaStreams.filter((s) => s.Type === 'Audio').find((s) => s.IsDefault)?.Index;
  const sourceDto = (source: Source, direct: boolean) => ({
    Protocol: 'File', Type: 'Default', IsRemote: false, ...source,
    SupportsTranscoding: true, SupportsDirectStream: direct, SupportsDirectPlay: direct,
    TranscodingSubProtocol: 'http', DefaultAudioStreamIndex: ownAudio(source),
  });

  const sortKey = (entry: Entry, by: string): string | number => {
    switch (by) {
      case 'DateCreated': case 'DateLastContentAdded': return entry.DateCreated;
      case 'PremiereDate': return entry.PremiereDate ?? '';
      case 'CommunityRating': return entry.CommunityRating ?? 0;
      case 'DatePlayed': return markOf(entry.Id).LastPlayedDate ?? '';
      case 'Runtime': return entry.RunTimeTicks ?? 0;
      // No dice in a test: an order that is not the names', the same every time.
      case 'Random': return [...entry.Id].reverse().join('');
      default: return entry.Name.toLowerCase();
    }
  };

  function listItems(q: (name: string) => string | undefined) {
    const parent = q('parentId');
    const recursive = q('recursive') === 'true';
    const ids = q('ids')?.split(',');
    let found = ids ? entries.filter((e) => ids.includes(e.Id)) : parent ? (recursive ? under(parent) : kids(parent)) : entries.filter((e) => e.Type !== 'CollectionFolder');
    const kinds = q('includeItemTypes')?.split(',');
    if (kinds) found = found.filter((e) => kinds.includes(e.Type));
    const words = q('searchTerm')?.toLowerCase();
    if (words) found = found.filter((e) => e.Name.toLowerCase().includes(words));
    const filters = q('filters')?.split(',') ?? [];
    if (filters.includes('IsUnplayed')) found = found.filter((e) => !userData(e).Played);
    if (filters.includes('IsFavorite')) found = found.filter((e) => markOf(e.Id).IsFavorite);
    const genres = q('genres')?.split('|');
    if (genres) found = found.filter((e) => e.Genres?.some((g) => genres.includes(g)));
    const people = q('personIds')?.split(',');
    if (people) found = found.filter((e) => e.people?.some((p) => people.includes(p.Id)));
    const by = q('sortBy')?.split(',') ?? [];
    const order = q('sortOrder')?.split(',') ?? [];
    found = [...found].sort((a, b) => {
      for (let i = 0; i < by.length; i++) {
        const [x, y] = [sortKey(a, by[i]), sortKey(b, by[i])];
        if (x !== y) return (x < y ? -1 : 1) * (order[i] === 'Descending' ? -1 : 1);
      }
      return 0;
    });
    const start = Number(q('startIndex') ?? 0);
    const limit = Number(q('limit') ?? found.length);
    return { Items: found.slice(start, start + limit).map((e) => dto(e)), TotalRecordCount: found.length, StartIndex: start };
  }

  /** The episode after the last one watched. A series nobody began is named only when it is asked about by itself. */
  function nextUp(seriesId: string | undefined, resumable: boolean) {
    const out: Entry[] = [];
    for (const series of entries.filter((e) => e.Type === 'Series' && (!seriesId || e.Id === seriesId))) {
      const episodes = episodesOf(series.Id).filter((e) => e.ParentIndexNumber !== 0);
      const last = episodes.findLastIndex((e) => markOf(e.Id).Played);
      const next = episodes[last + 1];
      if (!next || (last < 0 && !seriesId)) continue;
      if (!resumable && markOf(next.Id).PlaybackPositionTicks > 0) continue;
      out.push(next);
    }
    return out;
  }

  /** The newest unwatched of a library, an episode as its series. */
  function latest(parentId: string, limit: number) {
    const seen = new Set<string>();
    return under(parentId)
      .filter((e) => PLAYABLE.has(e.Type) && !markOf(e.Id).Played)
      .sort((a, b) => (a.DateCreated < b.DateCreated ? 1 : -1))
      .map((e) => (e.SeriesId ? byId.get(e.SeriesId)! : e))
      .filter((e) => !seen.has(e.Id) && !!seen.add(e.Id))
      .slice(0, limit)
      .map((e) => dto(e));
  }

  function playbackInfo(sent: Sent, id: string) {
    const entry = byId.get(id);
    if (!entry?.sources) return 404;
    const body = sent.body ?? {};
    const session = `play-${++plays}`;
    if (noStream.has(id)) return { MediaSources: [], PlaySessionId: session, ErrorCode: 'NoCompatibleStream' };
    const most = Number(body.MaxStreamingBitrate ?? Infinity);
    const device = /DeviceId="([^"]*)"/.exec(sent.authorization)?.[1] ?? '';
    const sources = entry.sources
      .filter((s) => !body.MediaSourceId || s.Id === body.MediaSourceId)
      .map((s) => {
        // As the real server: the tracks asked for are read only when the version they are of is named too.
        const named = body.MediaSourceId === s.Id;
        const asked = named && s.MediaStreams.some((t) => t.Type === 'Audio' && t.Index === body.AudioStreamIndex);
        const audioIndex = asked ? body.AudioStreamIndex : ownAudio(s);
        const subtitles = named && typeof body.SubtitleStreamIndex === 'number' ? { DefaultSubtitleStreamIndex: body.SubtitleStreamIndex } : {};
        const tracks = { DefaultAudioStreamIndex: audioIndex, ...subtitles };
        if (body.EnableDirectPlay !== false && s.Bitrate <= most) return { ...sourceDto(s, true), ...tracks };
        const reason = s.Bitrate > most ? 'ContainerBitrateExceedsLimit' : 'DirectPlayError';
        // The server's own address of the stream, the token in it as the real one writes it.
        const url = `/videos/${id}/master.m3u8?DeviceId=${device}&MediaSourceId=${s.Id}&VideoCodec=h264&AudioCodec=aac` +
          `&AudioStreamIndex=${audioIndex}` +
          `&VideoBitrate=${Math.min(most, s.Bitrate) - 128_000}&AudioBitrate=128000&SegmentContainer=ts&MinSegments=1&PlaySessionId=${session}` +
          `&ApiKey=${sent.token}&Tag=${s.ETag}&TranscodeReasons=${reason}`;
        return { ...sourceDto(s, false), ...tracks, TranscodingUrl: url, TranscodingSubProtocol: 'hls', TranscodingContainer: 'ts' };
      });
    return { MediaSources: sources, PlaySessionId: session };
  }

  /** What a report says of where the film is: kept as the real server keeps it. */
  function reported(body: any, stopped: boolean): null {
    const entry = byId.get(body?.ItemId);
    if (!entry) return null;
    const mark = markOf(entry.Id);
    const at = Number(body.PositionTicks ?? 0);
    mark.LastPlayedDate = now();
    if (!stopped) {
      mark.PlaybackPositionTicks = at;
      return null;
    }
    // A playing that failed says nothing of where the viewer is.
    if (body.Failed === true) return null;
    const part = entry.RunTimeTicks ? at / entry.RunTimeTicks : 0;
    // Seen nearly to the end it is watched; left in its first minutes it was not begun.
    if (part >= 0.9) Object.assign(mark, { Played: true, PlayCount: mark.PlayCount + 1, PlaybackPositionTicks: 0 });
    else mark.PlaybackPositionTicks = part < 0.05 ? 0 : at;
    return null;
  }

  function signIn(userId: string) {
    const token = `token-${++issued}`;
    tokens.set(token, userId);
    return { User: { Name: USER.name, ServerId: SERVER_ID, Id: userId, HasPassword: true }, AccessToken: token, ServerId: SERVER_ID };
  }

  type Answer = object | number | null;
  /** Sets a mark of an item there is, and answers as the server does: with what it now keeps of it. */
  const marked = (id: string, set: () => unknown): Answer => (byId.has(id) ? (set(), userData(byId.get(id)!)) : 404);
  type Query = (name: string) => string | undefined;
  type Route = [method: string, path: RegExp, answer: (sent: Sent, at: RegExpExecArray, q: Query) => Answer, open?: boolean];
  const OPEN = true;
  const routes: Route[] = [
    ['GET', /^\/System\/Info\/Public$/, () => ({
      LocalAddress: SERVER, ServerName: SERVER_NAME, Version: version, ProductName: 'Jellyfin Server', OperatingSystem: '', Id: SERVER_ID,
      StartupWizardCompleted: true,
    }), OPEN],
    ['POST', /^\/Users\/AuthenticateByName$/, ({ body }) => {
      const right = String(body?.Username).toLowerCase() === USER.name && body?.Pw === USER.password;
      return right ? signIn(USER.id) : 401;
    }, OPEN],
    ['POST', /^\/Sessions\/Logout$/, ({ token }) => (tokens.delete(token), null)],
    ['GET', /^\/QuickConnect\/Enabled$/, () => options.quickConnect !== false, OPEN],
    ['POST', /^\/QuickConnect\/Initiate$/, () => {
      if (options.quickConnect === false) return 401;
      const secret = `quick-secret-${++codes}`;
      const code = String(123455 + codes);
      quick.set(secret, { code, authenticated: false });
      return { Authenticated: false, Secret: secret, Code: code, DeviceId: DEVICE_ID, DeviceName: 'Frame Player', AppName: 'Frame Player' };
    }, OPEN],
    ['GET', /^\/QuickConnect\/Connect$/, (_, __, q) => {
      const state = quick.get(q('secret') ?? '');
      return state ? { Authenticated: state.authenticated, Secret: q('secret'), Code: state.code } : 404;
    }, OPEN],
    ['POST', /^\/Users\/AuthenticateWithQuickConnect$/, ({ body }) => (quick.get(body?.Secret)?.authenticated ? signIn(USER.id) : 400), OPEN],

    ['GET', /^\/UserViews$/, () => {
      const views = entries.filter((e) => e.Type === 'CollectionFolder');
      return { Items: views.map((e) => dto(e)), TotalRecordCount: views.length, StartIndex: 0 };
    }],
    ['GET', /^\/UserItems\/Resume$/, (_, __, q) => {
      const under_way = entries
        .filter((e) => PLAYABLE.has(e.Type) && markOf(e.Id).PlaybackPositionTicks > 0)
        .sort((a, b) => ((markOf(a.Id).LastPlayedDate ?? '') < (markOf(b.Id).LastPlayedDate ?? '') ? 1 : -1));
      return { Items: under_way.slice(0, Number(q('limit') ?? 16)).map((e) => dto(e)), TotalRecordCount: under_way.length, StartIndex: 0 };
    }],
    ['GET', /^\/Shows\/NextUp$/, (_, __, q) => {
      const next = nextUp(q('seriesId'), q('enableResumable') !== 'false');
      return { Items: next.slice(0, Number(q('limit') ?? 16)).map((e) => dto(e)), TotalRecordCount: next.length, StartIndex: 0 };
    }],
    ['GET', /^\/Items\/Latest$/, (_, __, q) => latest(q('parentId') ?? '', Number(q('limit') ?? 16))],
    ['GET', /^\/Items$/, (_, __, q) => listItems(q)],
    ['GET', /^\/Genres$/, (_, __, q) => {
      const names = [...new Set(under(q('parentId') ?? '').flatMap((e) => e.Genres ?? []))].sort();
      const items = names.map((Name) => ({ Name, ServerId: SERVER_ID, Id: `genre-${Name.toLowerCase()}`, Type: 'Genre' }));
      return { Items: items, TotalRecordCount: 0, StartIndex: 0 };
    }],
    ['GET', /^\/Persons$/, (_, __, q) => {
      const words = (q('searchTerm') ?? '').toLowerCase();
      const all = new Map(entries.flatMap((e) => e.people ?? []).map((p) => [p.Id, p]));
      const found = [...all.values()].filter((p) => p.Name.toLowerCase().includes(words));
      const portrait = (p: Person) => (p.PrimaryImageTag ? { Primary: p.PrimaryImageTag } : {});
      const items = found.map((p) => ({ Name: p.Name, ServerId: SERVER_ID, Id: p.Id, Type: 'Person', ImageTags: portrait(p), BackdropImageTags: [] }));
      return { Items: items.slice(0, Number(q('limit') ?? 100)), TotalRecordCount: items.length, StartIndex: 0 };
    }],
    ['GET', /^\/Items\/([^/]+)\/Similar$/, (_, at, q) => {
      const entry = byId.get(at[1]);
      if (!entry) return 404;
      const alike = entries.filter((e) => e.Id !== entry.Id && e.Type === entry.Type && e.Genres?.some((g) => entry.Genres?.includes(g)));
      return { Items: alike.slice(0, Number(q('limit') ?? 12)).map((e) => dto(e)), TotalRecordCount: alike.length, StartIndex: 0 };
    }],
    ['GET', /^\/Items\/([^/]+)$/, (_, at) => {
      if (byId.has(at[1])) return dto(byId.get(at[1])!, true);
      // A person of the casts, as the server answers for one: who they are beside their name.
      const one = entries.flatMap((e) => e.people ?? []).find((p) => p.Id === at[1]);
      if (!one) return 404;
      const portrait = one.PrimaryImageTag ? { Primary: one.PrimaryImageTag } : {};
      return { Name: one.Name, ServerId: SERVER_ID, Id: one.Id, Type: 'Person', ImageTags: portrait, BackdropImageTags: [], ...PEOPLE[one.Id] };
    }],
    ['GET', /^\/Shows\/([^/]+)\/Seasons$/, (_, at) => {
      if (!byId.has(at[1])) return 404;
      const seasons = kids(at[1]).filter((e) => e.Type === 'Season').sort((a, b) => a.IndexNumber! - b.IndexNumber!);
      return { Items: seasons.map((e) => dto(e)), TotalRecordCount: seasons.length, StartIndex: 0 };
    }],
    ['GET', /^\/Shows\/([^/]+)\/Episodes$/, (_, at, q) => {
      if (!byId.has(at[1])) return 404;
      const episodes = episodesOf(at[1]).filter((e) => !q('seasonId') || e.SeasonId === q('seasonId'));
      return { Items: episodes.map((e) => dto(e)), TotalRecordCount: episodes.length, StartIndex: 0 };
    }],
    ['GET', /^\/MediaSegments\/([^/]+)$/, (_, at) => {
      if (!byId.has(at[1])) return 404;
      const segments = (byId.get(at[1])?.segments ?? []).map((s, i) => ({ Id: `segment-${at[1]}-${i}`, ItemId: at[1], ...s }));
      return { Items: segments, TotalRecordCount: segments.length, StartIndex: 0 };
    }],

    ['POST', /^\/UserPlayedItems\/([^/]+)$/, (_, at) => marked(at[1], () => setPlayed(at[1], true))],
    ['DELETE', /^\/UserPlayedItems\/([^/]+)$/, (_, at) => marked(at[1], () => setPlayed(at[1], false))],
    ['POST', /^\/UserFavoriteItems\/([^/]+)$/, (_, at) => marked(at[1], () => (markOf(at[1]).IsFavorite = true))],
    ['DELETE', /^\/UserFavoriteItems\/([^/]+)$/, (_, at) => marked(at[1], () => (markOf(at[1]).IsFavorite = false))],

    ['POST', /^\/Items\/([^/]+)\/PlaybackInfo$/, (sent, at) => playbackInfo(sent, at[1])],
    ['POST', /^\/Sessions\/Playing$/, ({ body }) => reported(body, false)],
    ['POST', /^\/Sessions\/Playing\/Progress$/, ({ body }) => reported(body, false)],
    ['POST', /^\/Sessions\/Playing\/Stopped$/, ({ body }) => reported(body, true)],
  ];

  /** The paths of before 10.9, under the user's own, which the server still answers: each as the one that took its place. */
  const LEGACY: [RegExp, string][] = [
    [/^\/Users\/[^/]+\/Views$/, '/UserViews'],
    [/^\/Users\/[^/]+\/Items\/Resume$/, '/UserItems/Resume'],
    [/^\/Users\/[^/]+\/(Played|Favorite)Items\//, '/User$1Items/'],
    [/^\/Users\/[^/]+\/Items\//, '/Items/'],
  ];
  const modern = (path: string): string => {
    const [pattern, now] = LEGACY.find(([legacy]) => legacy.test(path)) ?? [];
    return pattern ? path.replace(pattern, now!) : path;
  };

  function answer(sent: Sent, url: URL): Response {
    if (broken && (!broken.only || broken.only.test(sent.path))) {
      if (broken.how === 'network') throw new TypeError('fetch failed');
      return new Response('Error processing request.', { status: broken.how });
    }
    // The server reads a parameter's name in any case.
    const params = new Map([...url.searchParams].map(([k, v]) => [k.toLowerCase(), v]));
    const q = (name: string) => params.get(name.toLowerCase());
    const asked = modern(sent.path);
    for (const [method, path, make, open] of routes) {
      const at = method === sent.method ? path.exec(asked) : null;
      if (!at) continue;
      if (!open && !tokens.has(sent.token)) return new Response(null, { status: 401 });
      const made = make(sent, at, q);
      if (made === null) return new Response(null, { status: 204 });
      return typeof made === 'number' ? new Response(made === 401 ? null : 'Error processing request.', { status: made }) : Response.json(made);
    }
    return new Response('Not Found', { status: 404 });
  }

  /** The server's `fetch`. A request to another address is one the test did not mean: it fails loudly. */
  async function fetch(input: string, init: RequestInit = {}): Promise<Response> {
    const url = new URL(input);
    if (url.origin !== SERVER) throw new Error(`the fake Jellyfin is at ${SERVER}, not at ${url.origin}`);
    const authorization = new Headers(init.headers).get('authorization') ?? '';
    let body: unknown;
    try {
      body = typeof init.body === 'string' && init.body ? JSON.parse(init.body) : undefined;
    } catch {
      body = init.body;
    }
    const sent: Sent = {
      n: ++ticks,
      method: (init.method ?? 'GET').toUpperCase(),
      path: url.pathname,
      query: Object.fromEntries(url.searchParams),
      body,
      authorization,
      token: /Token="([^"]*)"/.exec(authorization)?.[1] ?? '',
    };
    requests.push(sent);
    const wait = slowed.find((s) => s.only.test(sent.path))?.ms;
    if (wait) await new Promise((done) => setTimeout(done, wait));
    try {
      const made = answer(sent, url);
      sent.status = made.status;
      return made;
    } catch (e) {
      sent.status = 0;
      throw e;
    } finally {
      sent.answered = ++ticks;
    }
  }

  // How the library stands before anybody presses anything.
  Object.assign(markOf(ID.friday), { PlaybackPositionTicks: 600 * TICKS, LastPlayedDate: now() });
  setPlayed(ID.goldRush, true);
  setPlayed(ID.s1e1, true);

  const account = { server: SERVER, serverId: SERVER_ID, serverName: SERVER_NAME, version, deviceId: DEVICE_ID };

  return {
    fetch,
    /** Every request so far, in the order they came. */
    requests,
    /** The requests of a method to a path, or to the paths a pattern matches. */
    sent: (method: string, path: string | RegExp) =>
      requests.filter((r) => r.method === method && (typeof path === 'string' ? r.path === path : path.test(r.path))),
    /**
     * What `startPlugin` is given for a viewer who is signed in: the account kept, a token the server accepts, the
     * address allowed. `storage` goes beside the account (`{ prefs: … }`).
     */
    signedIn(storage: Record<string, unknown> = {}) {
      const { AccessToken } = signIn(USER.id);
      return {
        storage: { account: { ...account, userId: USER.id, userName: USER.name }, deviceId: DEVICE_ID, ...storage },
        secrets: { token: AccessToken },
        origins: [SERVER],
      };
    },
    /** The same for a viewer who gave the address and has not signed in. */
    signedOut: () => ({ storage: { account: { ...account }, deviceId: DEVICE_ID }, origins: [SERVER] }),
    /** Whether the server takes this token. */
    accepts: (token: string) => tokens.has(token),
    /** The token is taken back on the server, as its administrator does: the next request with it gets a 401. */
    revoke: (token: string) => void tokens.delete(token),
    /** The viewer entered the last Quick Connect code on another device. */
    approveQuick(): void {
      const last = [...quick.values()].at(-1);
      if (last) last.authenticated = true;
    },
    /** What the server keeps of the viewer about an item. */
    mark: (id: string): Readonly<Mark> => markOf(id),
    /** Sets it, as another device of the viewer's would. */
    setMark: (id: string, mark: Partial<Mark>) => void Object.assign(markOf(id), mark),
    setPlayed,
    /** From now on requests fail, as the network does or with a status; `only` those to the paths it matches. */
    fail(how: 'network' | number, only?: RegExp): void {
      broken = { how, only };
    },
    mend(): void {
      broken = null;
    },
    /** Answers to these paths take this long. */
    slow: (only: RegExp, ms: number) => void slowed.push({ only, ms }),
    /** Items the server has no stream of for this player: `PlaybackInfo` answers with no source. */
    noStream,
    /** The picture of an item's first version, as a newer file of it has: `setPicture(id, 3840, 2160)`. */
    setPicture(id: string, width: number, height: number): void {
      const video = byId.get(id)?.sources?.[0]?.MediaStreams.find((s) => s.Type === 'Video');
      if (video) Object.assign(video, { Width: width, Height: height });
    },
  };
}
