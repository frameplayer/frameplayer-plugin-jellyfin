// What a Jellyfin server says, as far as the plugin reads it. Every field may be missing: servers differ by
// version, and an item says only what was asked for in `fields`.

export type ItemType =
  | 'Movie' | 'Series' | 'Season' | 'Episode' | 'BoxSet' | 'Video' | 'MusicVideo' | 'Trailer' | 'Folder'
  | 'CollectionFolder' | 'UserView' | 'Person' | 'Playlist' | (string & {});

export interface UserData {
  PlaybackPositionTicks?: number;
  PlayedPercentage?: number;
  UnplayedItemCount?: number;
  Played?: boolean;
  IsFavorite?: boolean;
  /** ISO date of the last play. */
  LastPlayedDate?: string;
}

export interface MediaStream {
  Index: number;
  Type: 'Video' | 'Audio' | 'Subtitle' | 'EmbeddedImage' | 'Data' | (string & {});
  Codec?: string;
  Language?: string;
  /** The server's own wording: language, codec, channels. */
  DisplayTitle?: string;
  Title?: string;
  IsDefault?: boolean;
  IsForced?: boolean;
  /** A file beside the film, not a track inside it. */
  IsExternal?: boolean;
  IsTextSubtitleStream?: boolean;
  SupportsExternalStream?: boolean;
  Width?: number;
  Height?: number;
  /** `SDR`, `HDR10`, `HDR10Plus`, `HLG`, `DOVI`, `DOVIWithHDR10`… */
  VideoRangeType?: string;
  VideoRange?: string;
  Channels?: number;
  ChannelLayout?: string;
  BitRate?: number;
}

export interface MediaSource {
  Id: string;
  /** The version's name: "1080p", "Director's Cut". */
  Name?: string;
  Container?: string;
  ETag?: string;
  Bitrate?: number;
  Size?: number;
  RunTimeTicks?: number;
  SupportsDirectPlay?: boolean;
  SupportsDirectStream?: boolean;
  SupportsTranscoding?: boolean;
  /** Relative to the server's address; set when the server will convert. */
  TranscodingUrl?: string;
  DefaultAudioStreamIndex?: number;
  DefaultSubtitleStreamIndex?: number;
  MediaStreams?: MediaStream[];
}

export interface Chapter {
  StartPositionTicks?: number;
  Name?: string;
}

export interface Person {
  Id: string;
  Name?: string;
  /** The part played. */
  Role?: string;
  /** `Actor`, `Director`, `Writer`… */
  Type?: string;
  PrimaryImageTag?: string;
}

export interface Item {
  Id: string;
  Name?: string;
  OriginalTitle?: string;
  Type?: ItemType;
  /** Of a library: `movies`, `tvshows`, `boxsets`, `homevideos`, `musicvideos`, `mixed`… */
  CollectionType?: string;
  Overview?: string;
  Taglines?: string[];
  ProductionYear?: number;
  /** ISO date of the last year of a series that has ended. */
  EndDate?: string;
  Status?: string;
  PremiereDate?: string;
  /** A person's: where they were born, as the first. */
  ProductionLocations?: string[];
  RunTimeTicks?: number;
  /** "PG-13". */
  OfficialRating?: string;
  CommunityRating?: number;
  /** Rotten Tomatoes, 0 to 100. */
  CriticRating?: number;
  Genres?: string[];
  Studios?: { Name?: string; Id?: string }[];
  People?: Person[];
  Chapters?: Chapter[];
  MediaSources?: MediaSource[];
  /** Of the default version, on cards: asked with `fields=MediaStreams`. */
  MediaStreams?: MediaStream[];
  UserData?: UserData;
  ChildCount?: number;
  RecursiveItemCount?: number;
  IsFolder?: boolean;

  // An episode's place.
  SeriesId?: string;
  SeriesName?: string;
  SeasonId?: string;
  SeasonName?: string;
  /** An episode's number in its season; a season's number in its series. */
  IndexNumber?: number;
  /** An episode's season number. */
  ParentIndexNumber?: number;
  /** The last of the episodes one file holds. */
  IndexNumberEnd?: number;

  /** Its numbers in the public catalogs: `Imdb`, `Tmdb`, with the server's plugins `AniDB`, `AniList`. */
  ProviderIds?: Record<string, string | null>;
  /** How a series' episodes are numbered, where not as they were aired: `dvd`, `absolute`… */
  DisplayOrder?: string;

  // Pictures: an address needs the item's id and the picture's tag.
  ImageTags?: Record<string, string>;
  BackdropImageTags?: string[];
  SeriesPrimaryImageTag?: string;
  SeriesThumbImageTag?: string;
  ParentThumbItemId?: string;
  ParentThumbImageTag?: string;
  ParentBackdropItemId?: string;
  ParentBackdropImageTags?: string[];
}

export interface Items {
  Items?: Item[];
  TotalRecordCount?: number;
}

export interface PublicInfo {
  Id?: string;
  ServerName?: string;
  Version?: string;
  StartupWizardCompleted?: boolean;
}

export interface AuthResult {
  AccessToken?: string;
  User?: { Id: string; Name?: string };
}

export interface PlaybackInfo {
  MediaSources?: MediaSource[];
  PlaySessionId?: string;
  ErrorCode?: string;
}

export interface MediaSegment {
  /** `Intro`, `Outro`, `Recap`, `Preview`, `Commercial`. */
  Type?: string;
  StartTicks?: number;
  EndTicks?: number;
}

/** What the server is told while a film plays. */
export interface PlayState {
  ItemId: string;
  MediaSourceId: string;
  PlaySessionId?: string;
  PlayMethod: 'DirectPlay' | 'DirectStream' | 'Transcode';
  AudioStreamIndex?: number;
  SubtitleStreamIndex?: number;
  CanSeek: true;
  PositionTicks?: number;
  IsPaused?: boolean;
  EventName?: string;
  /** With a stop: it never played, so where the viewer was before stays. */
  Failed?: boolean;
}
