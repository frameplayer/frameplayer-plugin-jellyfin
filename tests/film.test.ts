// A film asked for again by the player, from its history and its queue (`open`), against the pretend server of
// `fake-jellyfin.ts`: what is refused and why, the film made, and the stream under a quality limit.

import { describe, expect, test } from 'bun:test';
import { startPlugin } from '@frameplayer/plugin/test';
import manifest from '../plugin.json';
import { idsOf } from '../src/lib/ids';
import { fakeJellyfin, ID, SERVER, SERVER_ID, type Fake } from './fake-jellyfin';

type Run = Awaited<ReturnType<typeof startPlugin>>;
type Options = NonNullable<Parameters<typeof startPlugin>[0]>;

/** A test's body with a started plugin: none of its errors at the end, and it is stopped whatever happened. */
async function watch(options: Options, body: (run: Run) => Promise<void>): Promise<void> {
  const run = await startPlugin(options);
  try {
    await body(run);
    expect(run.errors).toEqual([]);
  } finally {
    await run.stop();
  }
}

const viewer = (fake: Fake, prefs?: Record<string, unknown>): Options => ({ fetch: fake.fetch, ...fake.signedIn(prefs ? { prefs } : {}) });
const infos = (fake: Fake) => fake.sent('POST', /\/PlaybackInfo$/);
const reports = (fake: Fake) => fake.sent('POST', /^\/Sessions\/Playing/);
/** The lowest quality of the settings: under every film of the library but the clips. */
const LIMIT = { quality: 1_500_000 };
const TO_SECTION = { section: 'library' };

describe('a film that is refused', () => {
  test('a film from the history of another server is refused, and the server is not asked', async () => {
    const fake = fakeJellyfin();
    await watch(viewer(fake), async (run) => {
      expect(await run.open({ key: ID.charade, source: 'server-before' })).toEqual({ refused: 'unavailable', action: TO_SECTION });
      expect(await run.open({ key: ID.charade })).toEqual({ refused: 'unavailable', action: TO_SECTION });
      expect(fake.requests).toEqual([]);
    });
  });

  test('a film asked for before any server was given is refused', async () => {
    await watch({}, async (run) => {
      expect(await run.open({ key: ID.charade, source: SERVER_ID })).toEqual({ refused: 'unavailable', action: TO_SECTION });
    });
  });

  test('a signed-out viewer is sent to sign in, by a button that opens the section', async () => {
    const fake = fakeJellyfin();
    await watch({ fetch: fake.fetch, ...fake.signedOut() }, async (run) => {
      expect(await run.open({ key: ID.charade, source: SERVER_ID })).toEqual({ refused: 'sign-in', action: TO_SECTION });
      expect(fake.requests).toEqual([]);
    });
  });

  test('a sign-in the server took back is refused as one, and the viewer is signed out', async () => {
    const fake = fakeJellyfin();
    const options = viewer(fake);
    fake.revoke('token-1');
    await watch(options, async (run) => {
      expect(await run.open({ key: ID.charade, source: SERVER_ID })).toEqual({ refused: 'sign-in', action: TO_SECTION });
      await run.until(() => !run.secrets.token);
      const page = await run.mount();
      expect(page.find('text', { tone: 'error' }).text).toBe(run.strings['error.expired']);
    });
  });

  test('a film of a server whose address was taken back is refused for the access', async () => {
    const fake = fakeJellyfin();
    await watch({ ...viewer(fake), origins: [] }, async (run) => {
      expect(await run.open({ key: ID.charade, source: SERVER_ID })).toEqual({ refused: 'no-access', action: TO_SECTION });
      expect(fake.requests).toEqual([]);
    });
  });

  test('a film that is no longer on the server is refused as unavailable', async () => {
    const fake = fakeJellyfin();
    await watch(viewer(fake), async (run) => {
      expect(await run.open({ key: 'deleted-film', source: SERVER_ID })).toEqual({ refused: 'unavailable' });
      expect(fake.sent('GET', '/Items/deleted-film')[0].status).toBe(404);
      expect(run.secrets.token).toBe('token-1');
    });
  });

  test('a film the server has no stream of for this player is refused as unavailable', async () => {
    const fake = fakeJellyfin();
    fake.noStream.add(ID.charade);
    await watch(viewer(fake), async (run) => {
      expect(await run.open({ key: ID.charade, source: SERVER_ID })).toEqual({ refused: 'unavailable' });
    });
  });

  test('a version that is gone is refused as that version, and the film itself still opens', async () => {
    const fake = fakeJellyfin();
    await watch(viewer(fake), async (run) => {
      expect(await run.open({ key: ID.general, source: SERVER_ID, variant: 'general-directors-cut' })).toEqual({ refused: 'no-variant' });
      expect((await run.open({ key: ID.general, source: SERVER_ID }))?.key).toBe(ID.general);
    });
  });

  test('a film the viewer\'s account may not play is refused for the access', async () => {
    const fake = fakeJellyfin();
    fake.fail(403, /\/PlaybackInfo$/);
    await watch(viewer(fake), async (run) => {
      expect(await run.open({ key: ID.charade, source: SERVER_ID })).toEqual({ refused: 'no-access' });
    });
  });

  for (const how of ['network', 500] as const) {
    test(`a server that ${how === 'network' ? 'is not reached' : 'answers with an error'} is refused as the network, with "retry"`, async () => {
      const fake = fakeJellyfin();
      fake.fail(how);
      await watch(viewer(fake), async (run) => {
        expect(await run.open({ key: ID.charade, source: SERVER_ID })).toEqual({ refused: 'network', action: 'retry' });
        fake.mend();
        expect((await run.open({ key: ID.charade, source: SERVER_ID }))?.key).toBe(ID.charade);
      });
    });
  }
});

describe('a film named by another viewer in a room', () => {
  test('opens with this viewer\'s own sign-in, and tells a room nothing of the server or the account', async () => {
    const fake = fakeJellyfin();
    await watch(viewer(fake), async (run) => {
      const film = await run.open({ key: ID.charade, source: SERVER_ID, room: true });
      expect(film).toMatchObject({ key: ID.charade, source: SERVER_ID, shareable: true });
      // What a room is given to ask the others by.
      const told = `${film!.source}/${film!.key}`;
      for (const own of [new URL(SERVER).host, 'token-1', 'user-1', 'device-1']) expect(told).not.toContain(own);
    });
  });

  test('a key that is no id is refused, and never becomes a part of a request', async () => {
    const fake = fakeJellyfin();
    await watch(viewer(fake), async (run) => {
      for (const key of ['../Sessions/Logout?x=', 'charade/../../Users', 'charade?fields=Path', '', '%2e%2e', 'x'.repeat(65)]) {
        expect(await run.open({ key, source: SERVER_ID, room: true })).toEqual({ refused: 'unavailable' });
      }
      expect(await run.open({ key: ID.charade, source: 'their-server', room: true })).toEqual({ refused: 'unavailable', action: TO_SECTION });
      expect(fake.requests).toEqual([]);
    });
  });
});

describe('a film that opens', () => {
  test('the film is the file itself: the token never in its address, the sign-in in its headers', async () => {
    const fake = fakeJellyfin();
    await watch(viewer(fake), async (run) => {
      const film = await run.open({ key: ID.charade, source: SERVER_ID });
      expect(film).toMatchObject({ key: ID.charade, source: SERVER_ID, title: 'Charade (1963)' });
      const url = new URL(film!.url!);
      expect(url.origin + url.pathname).toBe(`${SERVER}/Videos/${ID.charade}/stream.mkv`);
      expect(url.searchParams.get('static')).toBe('true');
      // The plugin names itself by the version of its manifest.
      const who = `MediaBrowser Client="Frame Player", Device="Frame Player", DeviceId="device-1", Version="${manifest.version}", Token="token-1"`;
      expect(film!.headers).toEqual({ Authorization: who });
      // Nothing the player is handed but the headers knows the token: not the film's address, not a subtitle's.
      const { headers: _, ...rest } = film!;
      expect(JSON.stringify(rest)).not.toContain('token-1');
      expect(film!.subtitles?.map((file) => new URL(file.url).pathname)).toEqual([`/Videos/${ID.charade}/${ID.charade}/Subtitles/4/0/Stream.srt`]);
      expect(run.opened).toEqual([]);
    });
  });

  test('a film\'s chapters are named for the player', async () => {
    const fake = fakeJellyfin();
    await watch(viewer(fake), async (run) => {
      const film = await run.open({ key: ID.charade, source: SERVER_ID });
      expect(film!.chapters).toEqual([{ start: 0, title: 'Part 1' }, { start: 1400, title: 'Part 2' }, { start: 2800, title: 'Part 3' }]);
      // A film the server knows no parts of has none.
      expect((await run.open({ key: ID.friday, source: SERVER_ID }))!.chapters).toBeUndefined();
    });
  });

  test('an episode has its opening and credits to skip from the server, its series as the queue and its season as the group', async () => {
    const fake = fakeJellyfin();
    await watch(viewer(fake), async (run) => {
      const film = await run.open({ key: ID.s1e1, source: SERVER_ID });
      // The recap the server also knows is not the player's to skip.
      expect(film!.skip).toEqual({ intro: { start: 30, end: 90 }, credits: { start: 1500, end: 1560 } });
      expect(film!.title).toBe('The Beverly Hillbillies — S1 E1 — The Clampetts Strike Oil');
      expect(film!.group).toBe(ID.season1);
      expect(film!.episodes?.map((e) => e.key)).toEqual([ID.s1e1, ID.s1e2, ID.s2e1, ID.s2e2]);
      expect(fake.sent('GET', `/MediaSegments/${ID.s1e1}`).length).toBe(1);

      // An episode the server knows no opening of has nothing to skip: the player finds it itself.
      expect((await run.open({ key: ID.s1e2, source: SERVER_ID }))!.skip).toBeUndefined();
    });
  });

  test('an episode is named by its series in the public catalogs, a film by itself', async () => {
    const fake = fakeJellyfin();
    await watch(viewer(fake), async (run) => {
      expect((await run.open({ key: ID.s2e1, source: SERVER_ID }))!.ids).toEqual({ tmdb: 1930, imdb: 'tt0055662', season: 2, episode: 1 });
      expect((await run.open({ key: ID.charade, source: SERVER_ID }))!.ids).toEqual({ tmdb: 4808, imdb: 'tt0056923' });
      expect((await run.open({ key: ID.special, source: SERVER_ID }))!.ids).toBeUndefined();
      expect((await run.open({ key: ID.garden, source: SERVER_ID }))!.ids).toBeUndefined();

      // Nothing plays of an episode the player only reads the ends of: the numbers are not asked for.
      const asked = fake.sent('GET', '/Items').length;
      expect((await run.open({ key: ID.s1e2, source: SERVER_ID, prepare: true }))!.ids).toBeUndefined();
      expect(fake.sent('GET', '/Items').length).toBe(asked);

      // Without them the episode plays all the same.
      fake.fail(500, /^\/Items$/);
      const film = await run.open({ key: ID.s1e2, source: SERVER_ID });
      expect(film!.key).toBe(ID.s1e2);
      expect(film!.ids).toBeUndefined();
    });
  });

  test('an anime is named by the entry its episode is counted in', () => {
    const at = (season: number, more = {}) => ({ Id: 'e', Type: 'Episode', ParentIndexNumber: season, IndexNumber: 3, ...more });
    const series = { Id: 's', ProviderIds: { AniList: '154587', anidb: '17617', Tmdb: '209867', Imdb: 'tt22248376' } };
    expect(idsOf(at(1), series)).toEqual({ anilist: 154587, anidb: 17617, episode: 3 });
    // The series' entry is its first season: a later one goes by its own, or by the whole series.
    expect(idsOf(at(2), series, { Id: 'n', ProviderIds: { AniList: '182255' } })).toEqual({ anilist: 182255, episode: 3 });
    expect(idsOf(at(2), series)).toEqual({ tmdb: 209867, imdb: 'tt22248376', season: 2, episode: 3 });
    expect(idsOf(at(2), { Id: 's', ProviderIds: { AniList: '154587' } })).toBeUndefined();
    // Where the numbers would be of another episode, or are no numbers, nothing is said.
    expect(idsOf(at(2), { ...series, DisplayOrder: 'dvd' })).toBeUndefined();
    expect(idsOf(at(1, { IndexNumberEnd: 4 }), series)).toBeUndefined();
    expect(idsOf(at(0), series)).toBeUndefined();
    expect(idsOf(at(1), { Id: 's', ProviderIds: { Imdb: '', Tmdb: 'x', AniDB: '0' } })).toBeUndefined();
    expect(idsOf(at(1))).toBeUndefined();
  });

  test('a server that knows nothing of openings and credits is asked about them once', async () => {
    const fake = fakeJellyfin();
    // A server before 10.10 has no such address.
    fake.fail(404, /^\/MediaSegments\//);
    await watch(viewer(fake), async (run) => {
      const first = await run.open({ key: ID.s1e1, source: SERVER_ID });
      expect(first!.key).toBe(ID.s1e1);
      expect(first!.skip).toBeUndefined();
      expect((await run.open({ key: ID.s1e2, source: SERVER_ID }))!.key).toBe(ID.s1e2);
      expect(fake.sent('GET', /^\/MediaSegments\//).length).toBe(1);
    });
  });

  // One 404 for an item that is gone is read as "a server before 10.9": every later item is asked by the deprecated path.
  test('a film that is gone does not change the way the next films are asked for', async () => {
    const fake = fakeJellyfin();
    await watch(viewer(fake), async (run) => {
      expect(await run.open({ key: 'deleted-film', source: SERVER_ID })).toEqual({ refused: 'unavailable' });
      expect((await run.open({ key: ID.charade, source: SERVER_ID }))?.key).toBe(ID.charade);
      expect(fake.requests.filter((r) => r.path.endsWith(`/Items/${ID.charade}`)).map((r) => r.path)).toEqual([`/Items/${ID.charade}`]);
    });
  });

  test('where the viewer left a film on the server is where the player goes on from', async () => {
    const fake = fakeJellyfin();
    await watch(viewer(fake), async (run) => {
      const film = await run.open({ key: ID.friday, source: SERVER_ID });
      expect(film!.resume).toEqual({ position: 600, updatedAt: Date.parse(fake.mark(ID.friday).LastPlayedDate!) });
      expect(film!.startAt).toBeUndefined();
    });
  });

  test('a version asked for by the player is the one given', async () => {
    const fake = fakeJellyfin();
    await watch(viewer(fake), async (run) => {
      const film = await run.open({ key: ID.general, source: SERVER_ID, variant: ID.general4k });
      expect(film!.variant).toBe(ID.general4k);
      expect(film!.variants).toEqual([{ id: ID.general, label: 'The General · 1080p' }, { id: ID.general4k, label: 'Restored · 4K' }]);
      expect(new URL(film!.url!).searchParams.get('mediaSourceId')).toBe(ID.general4k);
      expect(infos(fake)[0].body.MediaSourceId).toBe(ID.general4k);
      expect(infos(fake)[0].body.AudioStreamIndex).toBeUndefined();
    });
  });

  test('another version of an episode leaves the queue as it is: the series is not asked for', async () => {
    const fake = fakeJellyfin();
    await watch(viewer(fake), async (run) => {
      const film = await run.open({ key: ID.s1e1, source: SERVER_ID, variant: ID.s1e1 });
      expect(film!.key).toBe(ID.s1e1);
      expect(film!.episodes).toBeUndefined();
      expect(fake.sent('GET', `/Shows/${ID.series}/Episodes`)).toEqual([]);
    });
  });

  test('a film the player only reads the ends of is the file itself, whatever the quality limit, and is not reported as played', async () => {
    const fake = fakeJellyfin();
    await watch(viewer(fake, LIMIT), async (run) => {
      const film = await run.open({ key: ID.s1e2, source: SERVER_ID, prepare: true });
      const url = new URL(film!.url!);
      expect(url.pathname).toBe(`/Videos/${ID.s1e2}/stream.mkv`);
      expect(url.searchParams.get('static')).toBe('true');
      expect(film!.url).not.toContain('token-1');
      expect(film!.headers?.Authorization).toContain('Token="token-1"');

      // Nothing was registered: what the player says of that key reaches nobody.
      await run.playback({ type: 'started', key: ID.s1e2, source: SERVER_ID });
      await run.playback({ type: 'stopped', key: ID.s1e2, source: SERVER_ID, position: 100 });
      expect(reports(fake)).toEqual([]);
    });
  });

  test('a film to read the ends of that cannot be had is nothing at all, never a refusal', async () => {
    const fake = fakeJellyfin();
    await watch(viewer(fake), async (run) => {
      expect(await run.open({ key: 'deleted-film', source: SERVER_ID, prepare: true })).toBeUndefined();
      expect(await run.open({ key: ID.charade, source: 'server-before', prepare: true })).toBeUndefined();
      fake.fail('network');
      expect(await run.open({ key: ID.charade, source: SERVER_ID, prepare: true })).toBeUndefined();
      fake.mend();
      fake.revoke('token-1');
      expect(await run.open({ key: ID.charade, source: SERVER_ID, prepare: true })).toBeUndefined();
    });
  });
});

describe('under a quality limit', () => {
  test('a film heavier than the limit is a converted stream, with every text subtitle as a file and the soundtracks as variants', async () => {
    const fake = fakeJellyfin();
    await watch(viewer(fake, LIMIT), async (run) => {
      const film = await run.open({ key: ID.charade, source: SERVER_ID });
      const url = new URL(film!.url!);
      // The server's own address of the stream, as it gave it.
      expect(url.origin + url.pathname).toBe(`${SERVER}/videos/${ID.charade}/master.m3u8`);
      expect(url.searchParams.get('PlaySessionId')).toBe('play-1');
      expect(url.searchParams.get('AudioStreamIndex')).toBe('2');
      expect(film!.headers?.Authorization).toContain('Token="token-1"');
      // A converted stream carries no subtitles: the track inside the file is a file now too, and is counted with them.
      expect(film!.subtitles).toEqual([
        { url: `${SERVER}/Videos/${ID.charade}/${ID.charade}/Subtitles/1/0/Stream.srt`, title: 'English - SUBRIP', lang: 'eng' },
        { url: `${SERVER}/Videos/${ID.charade}/${ID.charade}/Subtitles/4/0/Stream.srt`, title: 'Russian - SUBRIP - External', lang: 'rus' },
      ]);
      expect(film!.variants).toEqual([
        { id: `${ID.charade}|a2`, label: 'English - AAC - Stereo - Default', lang: 'eng' },
        { id: `${ID.charade}|a3`, label: 'Russian - AAC - Stereo', lang: 'rus' },
      ]);
      expect(film!.variant).toBe(`${ID.charade}|a2`);
      // One soundtrack in the stream: there is no track of it to name.
      expect(film!.audio).toBeUndefined();
      expect(film!.chapters?.length).toBe(3);
      expect(infos(fake)[0].body).toMatchObject({ MaxStreamingBitrate: 1_500_000, DeviceProfile: { MaxStreamingBitrate: 1_500_000 } });
    });
  });

  test('a soundtrack chosen in the player asks the server for the stream with that soundtrack', async () => {
    const fake = fakeJellyfin();
    await watch(viewer(fake, LIMIT), async (run) => {
      const film = await run.open({ key: ID.charade, source: SERVER_ID, variant: `${ID.charade}|a3` });
      expect(infos(fake)[0].body).toMatchObject({ MediaSourceId: ID.charade, AudioStreamIndex: 3, MaxStreamingBitrate: 1_500_000 });
      expect(new URL(film!.url!).searchParams.get('AudioStreamIndex')).toBe('3');
      expect(film!.variant).toBe(`${ID.charade}|a3`);
      expect(film!.variants?.map((v) => v.id)).toEqual([`${ID.charade}|a2`, `${ID.charade}|a3`]);
    });
  });

  test('a film with two versions offers the other version beside the stream', async () => {
    const fake = fakeJellyfin();
    await watch(viewer(fake, LIMIT), async (run) => {
      const film = await run.open({ key: ID.general, source: SERVER_ID });
      expect(new URL(film!.url!).pathname).toBe(`/videos/${ID.general}/master.m3u8`);
      expect(film!.variants?.map((v) => v.id)).toEqual([ID.general, ID.general4k]);
      expect(film!.variant).toBe(ID.general);
    });
  });

  test('a film lighter than the limit still plays as the file it is', async () => {
    const fake = fakeJellyfin();
    await watch(viewer(fake, LIMIT), async (run) => {
      const film = await run.open({ key: ID.garden, source: SERVER_ID });
      expect(new URL(film!.url!).pathname).toBe(`/Videos/${ID.garden}/stream.mkv`);
      expect(film!.variants).toBeUndefined();
    });
  });

  // The real server writes the token into the stream's address (`ApiKey=…`), and the plugin hands that address on as it is.
  test('the token is not in the address of a converted stream either', async () => {
    const fake = fakeJellyfin();
    await watch(viewer(fake, LIMIT), async (run) => {
      const film = await run.open({ key: ID.charade, source: SERVER_ID });
      expect(film!.url).toContain('master.m3u8');
      expect(film!.url).not.toContain('token-1');
    });
  });
});
