// The plugin against a real Jellyfin server: what no pretend server can say. Skipped unless a server is named:
//
//   dev/jellyfin-up.sh
//   JELLYFIN_URL=http://127.0.0.1:8096 JELLYFIN_USER=demo JELLYFIN_PASS=demo bun test tests/live.test.ts
//
// It reads the library and writes the play state of the account it is given: use a server made for it.

import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import type { Film } from '@frameplayer/plugin';
import { startPlugin } from '@frameplayer/plugin/test';

const URL_ = process.env.JELLYFIN_URL?.replace(/\/+$/, '');
const live = URL_ ? describe : describe.skip;

const DEVICE = 'frameplayer-live-test';
const AUTH = `MediaBrowser Client="Frame Player", Device="Frame Player", DeviceId="${DEVICE}", Version="test"`;
const CAPABILITIES = {
  video: ['h264', 'hevc', 'av1', 'vp9', 'mpeg4', 'mpeg2video'],
  audio: ['aac', 'opus', 'flac', 'ac3', 'eac3', 'dts', 'truehd', 'mp3', 'vorbis'],
  containers: ['mkv', 'mp4', 'webm', 'ts'],
  streams: ['hls'],
  hdr: ['hdr10', 'hlg'],
  subtitles: ['srt', 'ass', 'vtt', 'pgs'],
  maxResolution: { width: 8192, height: 4320 },
};

live('a real server', () => {
  let token = '';
  let userId = '';
  let serverId = '';
  let run: Awaited<ReturnType<typeof startPlugin>>;

  const server = async (path: string, init: RequestInit = {}) => {
    const answer = await fetch(URL_ + path, { ...init, headers: { Authorization: `${AUTH}, Token="${token}"`, 'Content-Type': 'application/json', ...init.headers } });
    const text = await answer.text();
    if (!answer.ok) throw new Error(`${path}: ${answer.status} ${text.slice(0, 200)}`);
    return text ? JSON.parse(text) : null;
  };
  const items = async (params: string) => (await server(`/Items?userId=${userId}&recursive=true&${params}`)).Items as any[];
  const start = (prefs: Record<string, unknown> = {}) =>
    startPlugin({
      fetch: (url, init) => fetch(url, init),
      origins: [new URL(URL_!).origin],
      storage: { account: { server: URL_, serverId, serverName: 'live', deviceId: DEVICE, userId, userName: 'live' }, deviceId: DEVICE, prefs },
      secrets: { token },
      capabilities: CAPABILITIES,
    });
  const film = async (key: string, more: Record<string, unknown> = {}): Promise<Film> => {
    const answer = await run.open({ key, source: serverId, ...more });
    expect(answer && 'url' in answer, JSON.stringify(answer)).toBe(true);
    return answer as Film;
  };

  beforeAll(async () => {
    serverId = (await (await fetch(`${URL_}/System/Info/Public`)).json()).Id;
    const signed = await server('/Users/AuthenticateByName', { method: 'POST', body: JSON.stringify({ Username: process.env.JELLYFIN_USER, Pw: process.env.JELLYFIN_PASS }) });
    token = signed.AccessToken;
    userId = signed.User.Id;
    run = await start();
  });
  afterAll(async () => {
    await run?.stop();
  });

  test('a film plays as the file it is, with the token in a header and not in the address', async () => {
    const [movie] = await items('includeItemTypes=Movie&searchTerm=Night%20of%20the%20Living');
    const made = await film(movie.Id);
    expect(made.url).toContain('static=true');
    expect(made.url).not.toContain(token);
    expect(made.title).toBe('Night of the Living Dead (1968)');
    expect(made.source).toBe(serverId);
    expect(made.chapters?.length).toBe(3);

    const part = await fetch(made.url, { headers: { ...made.headers, Range: 'bytes=0-1023' } });
    expect(part.status).toBe(206);
    expect((await part.arrayBuffer()).byteLength).toBe(1024);
  });

  test('an episode and a film are named by their numbers in the public catalogs', async () => {
    const [series] = await items('includeItemTypes=Series&searchTerm=Beverly&fields=ProviderIds');
    const episode = (await items(`includeItemTypes=Episode&parentId=${series.Id}`)).find((e) => e.ParentIndexNumber === 2 && e.IndexNumber === 1);
    expect((await film(episode.Id)).ids).toEqual({ tmdb: 1930, imdb: 'tt0055662', season: 2, episode: 1 });
    const [movie] = await items('includeItemTypes=Movie&searchTerm=Charade');
    expect((await film(movie.Id)).ids).toEqual({ tmdb: 4808, imdb: 'tt0056923' });
  });

  test('subtitle files beside a film are given, and the server answers for them', async () => {
    const [movie] = await items('includeItemTypes=Movie&searchTerm=Night%20of%20the%20Living');
    const made = await film(movie.Id);
    expect(made.subtitles?.length).toBe(2);
    for (const file of made.subtitles!) {
      const answer = await fetch(file.url, { headers: made.headers });
      expect(answer.status, file.url).toBe(200);
      expect(await answer.text()).toContain('External');
    }
  });

  test('the versions of a film are its variants, and one is opened by its id', async () => {
    const [movie] = await items('includeItemTypes=Movie&searchTerm=Nosferatu');
    const made = await film(movie.Id);
    expect(made.variants?.length).toBe(2);
    expect(made.variants!.map((v) => v.id)).toContain(made.variant!);
    const other = made.variants!.find((v) => v.id !== made.variant)!;
    const second = await film(movie.Id, { variant: other.id });
    expect(second.variant).toBe(other.id);
    expect(second.url).not.toBe(made.url);
    expect((await fetch(second.url, { headers: { ...second.headers, Range: 'bytes=0-15' } })).status).toBe(206);
  });

  test('an episode comes with its series as the queue, in order', async () => {
    const [episode] = await items('includeItemTypes=Episode&searchTerm=Getting%20Settled');
    const made = await film(episode.Id);
    expect(made.group).toBeTruthy();
    expect(made.episodes?.length).toBe(8);
    expect(made.episodes!.map((e) => e.key)).toContain(episode.Id);
    expect(made.episodes![0].title).toStartWith('S1 E1');
    expect(made.title).toContain('S1 E2');
    // The next one, which the player only reads the ends of.
    const next = await film(made.episodes![2].key, { prepare: true });
    expect(next.url).toContain('static=true');
  });

  test('what is watched is told to the server, and comes back as where to go on from', async () => {
    const [movie] = await items('includeItemTypes=Movie&searchTerm=The%20General');
    await server(`/UserPlayedItems/${movie.Id}?userId=${userId}`, { method: 'DELETE' });
    await film(movie.Id);
    const event = { key: movie.Id, source: serverId, session: 7, duration: 420, paused: false };
    await run.playback({ ...event, type: 'started', position: 0 });
    await run.playback({ ...event, type: 'progress', position: 120 });
    await run.playback({ ...event, type: 'stopped', position: 200 });
    const after = await server(`/Items/${movie.Id}?userId=${userId}`);
    expect(Math.round(after.UserData.PlaybackPositionTicks / 10_000_000)).toBe(200);
    const again = await film(movie.Id);
    expect(Math.round(again.resume!.position)).toBe(200);
    expect(again.resume!.updatedAt).toBeGreaterThan(Date.now() - 60_000);

    // Played to its end: the server marks it seen.
    await run.playback({ ...event, session: 8, type: 'started', position: 200 });
    await run.playback({ ...event, session: 8, type: 'ended', position: 420 });
    await run.playback({ ...event, session: 8, type: 'stopped', position: 420 });
    // The second film() above was never claimed by session 8's first event… it was: by key.
    const done = await server(`/Items/${movie.Id}?userId=${userId}`);
    expect(done.UserData.Played).toBe(true);
    await server(`/UserPlayedItems/${movie.Id}?userId=${userId}`, { method: 'DELETE' });
  });

  test('a film closed before it began keeps the place it was left at', async () => {
    const [movie] = await items('includeItemTypes=Movie&searchTerm=Charade');
    try {
      await film(movie.Id);
      const event = { key: movie.Id, source: serverId, session: 21, duration: 420, paused: false };
      await run.playback({ ...event, type: 'started', position: 0 });
      await run.playback({ ...event, type: 'stopped', position: 150 });
      await film(movie.Id);
      await run.playback({ ...event, session: 22, type: 'stopped', position: 0 });
      const after = await server(`/Items/${movie.Id}?userId=${userId}`);
      expect(Math.round(after.UserData.PlaybackPositionTicks / 10_000_000)).toBe(150);
    } finally {
      await server(`/UserPlayedItems/${movie.Id}?userId=${userId}`, { method: 'POST' });
      await server(`/UserPlayedItems/${movie.Id}?userId=${userId}`, { method: 'DELETE' });
    }
  });

  test('under a limit of quality the server converts, with every text track as a file and the soundtracks as variants', async () => {
    const limited = await start({ quality: 1_500_000 });
    try {
      const [movie] = await items('includeItemTypes=Movie&searchTerm=Night%20of%20the%20Living');
      const made = (await limited.open({ key: movie.Id, source: serverId })) as Film;
      expect(made.url).toContain('.m3u8');
      expect(made.url).not.toContain(token);
      expect(made.subtitles?.length).toBe(3);
      expect(made.variants?.length).toBe(2);
      const playlist = await fetch(made.url, { headers: made.headers });
      expect(playlist.status).toBe(200);
      expect(await playlist.text()).toContain('#EXTM3U');
      const inside = await fetch(made.subtitles![0].url, { headers: made.headers });
      expect(inside.status).toBe(200);
      // Tell the server it is over, so that it stops converting.
      const event = { key: movie.Id, source: serverId, session: 1, duration: 420, paused: false };
      await limited.playback({ ...event, type: 'started', position: 0 });
      await limited.playback({ ...event, type: 'stopped', position: 0 });
    } finally {
      await limited.stop();
    }
  });
});
