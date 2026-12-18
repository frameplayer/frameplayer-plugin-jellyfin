// What the player can play, said to the server in the server's own terms.
//
// The plugin does not decide what is converted. It tells the server which codecs the player decodes (the player's
// own list, by FFmpeg's names, which are Jellyfin's too) and how much the viewer lets a stream weigh, and the
// server answers each film with the file as it is or with a stream it makes.

import type { Capabilities } from '@frameplayer/plugin';

/** Subtitle formats the player draws from inside a file. */
const EMBEDDED = ['ass', 'ssa', 'srt', 'subrip', 'vtt', 'webvtt', 'mov_text', 'pgssub', 'pgs', 'dvdsub', 'dvbsub', 'sub', 'smi', 'ttml', 'text', 'microdvd', 'eia_608'];
/** Text formats the server hands over as files of their own. */
const EXTERNAL = ['srt', 'subrip', 'ass', 'ssa', 'vtt', 'webvtt'];

/** What a server may convert into, of what the player decodes, best first. H.264 first: any server makes it fast. */
const TRANSCODE_VIDEO = ['h264', 'hevc'];
const TRANSCODE_AUDIO = ['aac', 'ac3', 'eac3', 'mp3', 'opus', 'flac'];

/** No limit of the plugin's: above what any file needs, so quality is the server's and the network's to limit. */
export const UNLIMITED = 400_000_000;

/**
 * A device profile from the player's decoders. An empty list (a player that could not say) names no codec at all,
 * which the server reads as "any": the player is mpv, and that is the honest default.
 */
export function deviceProfile(capabilities: Partial<Capabilities> | null | undefined, maxBitrate = UNLIMITED) {
  const video = capabilities?.video ?? [];
  const audio = capabilities?.audio ?? [];
  const can = (list: readonly string[], name: string) => list.length === 0 || list.includes(name);
  const transcodeVideo = TRANSCODE_VIDEO.filter((c) => can(video, c));
  const transcodeAudio = TRANSCODE_AUDIO.filter((c) => can(audio, c));
  const most = capabilities?.maxResolution;
  return {
    Name: 'Frame Player',
    MaxStreamingBitrate: maxBitrate,
    MaxStaticBitrate: maxBitrate,
    MusicStreamingTranscodingBitrate: 384_000,
    DirectPlayProfiles: [
      // No container named: every container the server can send, the player opens.
      { Type: 'Video', VideoCodec: video.join(','), AudioCodec: audio.join(',') },
      { Type: 'Audio', AudioCodec: audio.join(',') },
    ],
    TranscodingProfiles: [
      {
        Type: 'Video',
        Context: 'Streaming',
        Protocol: 'hls',
        Container: 'ts',
        VideoCodec: (transcodeVideo.length ? transcodeVideo : ['h264']).join(','),
        AudioCodec: (transcodeAudio.length ? transcodeAudio : ['aac']).join(','),
        MaxAudioChannels: '6',
        MinSegments: 1,
        BreakOnNonKeyFrames: true,
      },
    ],
    ContainerProfiles: [],
    // A picture larger than the player decodes is the one thing a codec's name does not say.
    CodecProfiles: most?.width && most.height
      ? [{
          Type: 'Video',
          Conditions: [
            { Condition: 'LessThanEqual', Property: 'Width', Value: String(most.width), IsRequired: false },
            { Condition: 'LessThanEqual', Property: 'Height', Value: String(most.height), IsRequired: false },
          ],
        }]
      : [],
    // Subtitles inside the file are the player's to draw; text ones the server also gives as files, which is how
    // they reach a stream the server converts.
    SubtitleProfiles: [
      ...EMBEDDED.map((Format) => ({ Format, Method: 'Embed' })),
      ...EXTERNAL.map((Format) => ({ Format, Method: 'External' })),
    ],
    ResponseProfiles: [],
  };
}
