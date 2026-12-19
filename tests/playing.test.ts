// What the server is told while a film plays (`playback`), against the pretend server of `fake-jellyfin.ts`: the
// reports and their order, the tracks picked in the player, a stream that failed, and the pages after a film ended.

import { describe, expect, test } from 'bun:test';
import { startPlugin } from '@frameplayer/plugin/test';
import { fakeJellyfin, ID, SERVER_ID, TICKS, type Fake } from './fake-jellyfin';

type Run = Awaited<ReturnType<typeof startPlugin>>;
type Options = NonNullable<Parameters<typeof startPlugin>[0]>;
type Event = Parameters<Run['playback']>[0];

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
/** Every report, in the order the server got them; `kind` is '', 'Progress' or 'Stopped'. */
const reports = (fake: Fake) => fake.sent('POST', /^\/Sessions\/Playing/);
const kind = (path: string) => path.split('/')[3] ?? '';

/** The film is handed to the player as its history does it; the events that follow are of the player's session 1. */
async function opened(run: Run, key: string = ID.charade) {
  const film = await run.open({ key, source: SERVER_ID });
  expect(film?.key).toBe(key);
  return (type: Event['type'], more: Partial<Event> = {}) => run.playback({ type, key, source: SERVER_ID, ...more });
}

describe('the reports', () => {
  test('a film that started is reported to the server as playing, with the stream it plays from', async () => {
    const fake = fakeJellyfin();
    await watch(viewer(fake), async (run) => {
      const tell = await opened(run);
      await tell('started');
      await run.until(() => reports(fake).length === 1);
      const [start] = reports(fake);
      expect(start.path).toBe('/Sessions/Playing');
      expect(start.token).toBe('token-1');
      expect(start.body).toEqual({
        ItemId: ID.charade, MediaSourceId: ID.charade, PlaySessionId: 'play-1', PlayMethod: 'DirectPlay', AudioStreamIndex: 2, CanSeek: true,
        PositionTicks: 0, IsPaused: false,
      });
    });
  });

  test('progress, a pause and going on are reported with where the film is', async () => {
    const fake = fakeJellyfin();
    await watch(viewer(fake), async (run) => {
      const tell = await opened(run);
      await tell('started');
      await tell('progress', { position: 12.5 });
      await tell('paused', { position: 61, paused: true });
      await tell('resumed', { position: 61 });
      await run.until(() => reports(fake).length === 4);
      expect(reports(fake).slice(1).map((r) => [kind(r.path), r.body.EventName, r.body.PositionTicks, r.body.IsPaused])).toEqual([
        ['Progress', 'TimeUpdate', 12.5 * TICKS, false], ['Progress', 'Pause', 61 * TICKS, true], ['Progress', 'Unpause', 61 * TICKS, false],
      ]);
      for (const sent of reports(fake)) expect(sent.body).toMatchObject({ ItemId: ID.charade, PlaySessionId: 'play-1', PlayMethod: 'DirectPlay' });
      // The server keeps the place for the viewer's other devices.
      expect(fake.mark(ID.charade).PlaybackPositionTicks).toBe(61 * TICKS);
    });
  });

  test('a track picked in the player is reported as the server\'s own stream, and no subtitles as -1', async () => {
    const fake = fakeJellyfin();
    await watch(viewer(fake), async (run) => {
      const tell = await opened(run);
      await tell('started');
      // The second soundtrack is the server's stream 3; the second subtitle track is the file beside the film, stream 4.
      await tell('track', { position: 30, track: { kind: 'audio', place: 2 } });
      await tell('track', { position: 31, track: { kind: 'subtitle', place: 2, external: true } });
      await tell('track', { position: 32, track: { kind: 'subtitle', place: 1 } });
      await tell('track', { position: 33, track: { kind: 'subtitle', place: null } });
      await tell('progress', { position: 40 });
      await run.until(() => reports(fake).length === 6);
      expect(reports(fake).map((r) => [kind(r.path), r.body.AudioStreamIndex, r.body.SubtitleStreamIndex])).toEqual([
        ['', 2, undefined], ['Progress', 3, undefined], ['Progress', 3, 4], ['Progress', 3, 1], ['Progress', 3, -1], ['Progress', 3, -1],
      ]);
      expect(reports(fake)[1].body).toMatchObject({ EventName: 'TimeUpdate', PositionTicks: 30 * TICKS });
    });
  });

  test('a track the film does not have leaves what is reported as it was', async () => {
    const fake = fakeJellyfin();
    await watch(viewer(fake), async (run) => {
      const tell = await opened(run);
      await tell('track', { track: { kind: 'audio', place: 9 } });
      await tell('track', { track: { kind: 'audio', place: null } });
      await run.until(() => reports(fake).length === 2);
      expect(reports(fake).map((r) => r.body.AudioStreamIndex)).toEqual([2, 2]);
    });
  });

  test('a film that played to its end and was then closed is reported stopped once, and the server marks it watched', async () => {
    const fake = fakeJellyfin();
    await watch(viewer(fake), async (run) => {
      const tell = await opened(run);
      await tell('started');
      await tell('ended', { position: 4199 });
      await tell('stopped', { position: 4199 });
      await run.settle();
      expect(reports(fake).map((r) => kind(r.path))).toEqual(['', 'Stopped']);
      expect(reports(fake)[1].body).toMatchObject({ ItemId: ID.charade, PlaySessionId: 'play-1', PositionTicks: 4199 * TICKS });
      expect(reports(fake)[1].body.EventName).toBeUndefined();
      expect(fake.mark(ID.charade)).toMatchObject({ Played: true, PlaybackPositionTicks: 0 });

      // Nothing more is said of an opening that ended.
      await tell('progress', { position: 10 });
      await run.settle();
      expect(reports(fake).length).toBe(2);
    });
  });

  test('a film closed before it began leaves the place the viewer was at', async () => {
    const fake = fakeJellyfin();
    fake.setMark(ID.charade, { PlaybackPositionTicks: 3000 * TICKS });
    await watch(viewer(fake), async (run) => {
      const tell = await opened(run);
      await tell('stopped', { position: 0 });
      const [stop] = reports(fake);
      expect(kind(stop.path)).toBe('Stopped');
      expect(stop.body).toMatchObject({ Failed: true, PlaySessionId: 'play-1' });
      expect(fake.mark(ID.charade).PlaybackPositionTicks).toBe(3000 * TICKS);

      // One that was seen, if only its first second, is where the viewer is.
      const again = await opened(run);
      await again('started', { session: 2 });
      await again('stopped', { session: 2, position: 2000 });
      expect(reports(fake).at(-1)!.body.Failed).toBeUndefined();
      expect(fake.mark(ID.charade).PlaybackPositionTicks).toBe(2000 * TICKS);
    });
  });

  test('the reports reach a slow server in the order things happened, each after the one before was answered', async () => {
    const fake = fakeJellyfin();
    fake.slow(/^\/Sessions\/Playing$/, 40);
    await watch(viewer(fake), async (run) => {
      const tell = await opened(run);
      await tell('started');
      // Where the film is, is not said to a server that is behind: the pause that follows says it.
      await tell('progress', { position: 5 });
      await tell('paused', { position: 6, paused: true });
      // The player waits for the answer to a stop, and with it for everything said before.
      await tell('stopped', { position: 6 });
      const [start, ...later] = reports(fake);
      expect([start, ...later].map((r) => kind(r.path))).toEqual(['', 'Progress', 'Stopped']);
      expect(later[0].body.EventName).toBe('Pause');
      expect(later[0].n).toBeGreaterThan(start.answered!);
      expect(later[1].n).toBeGreaterThan(later[0].answered!);
    });
  });

  test('a report the server did not take does not hold up the next ones', async () => {
    const fake = fakeJellyfin();
    await watch(viewer(fake), async (run) => {
      const tell = await opened(run);
      fake.fail('network', /^\/Sessions\/Playing$/);
      await tell('started');
      await tell('progress', { position: 20 });
      fake.fail(500, /^\/Sessions\/Playing\/Progress$/);
      await tell('progress', { position: 30 });
      fake.mend();
      await tell('stopped', { position: 2100 });
      expect(reports(fake).map((r) => [kind(r.path), r.status])).toEqual([['', 0], ['Progress', 204], ['Progress', 500], ['Stopped', 204]]);
      expect(run.log.filter((line) => line.level === 'warn').length).toBe(2);
      expect(run.secrets.token).toBe('token-1');
    });
  });

  test('a film of another server, or one this plugin did not hand to the player, reports nothing', async () => {
    const fake = fakeJellyfin();
    await watch(viewer(fake), async (run) => {
      await opened(run);
      for (const type of ['started', 'progress', 'stopped'] as const) {
        await run.playback({ type, key: ID.charade, source: 'server-before', position: 50 });
        await run.playback({ type, key: ID.charade, position: 50 });
        await run.playback({ type, key: ID.general, source: SERVER_ID, position: 50, session: 7 });
      }
      await run.settle();
      expect(reports(fake)).toEqual([]);
      expect(fake.mark(ID.charade).PlaybackPositionTicks).toBe(0);
    });
  });

  test('a film played from its page is reported as the opening the player numbered', async () => {
    const fake = fakeJellyfin();
    await watch(viewer(fake, { quality: 1_500_000 }), async (run) => {
      const page = await run.mount({ kind: 'search', query: 'Charade' });
      await page.press(await run.until(() => page.find('card', 'Charade')));
      await page.press(await run.until(() => page.find('button', run.strings['play.play'])));
      await run.until(() => run.opened[0]);
      await run.playback({ type: 'started', key: ID.charade, source: SERVER_ID, session: 1 });
      await run.until(() => reports(fake).length === 1);
      // Under the quality limit it is the server's own stream that plays.
      expect(reports(fake)[0].body).toMatchObject({ ItemId: ID.charade, PlaySessionId: 'play-1', PlayMethod: 'Transcode', AudioStreamIndex: 2 });
    });
  });

  test('two openings of one film are told apart: each reports with its own stream', async () => {
    const fake = fakeJellyfin();
    await watch(viewer(fake), async (run) => {
      await run.open({ key: ID.general, source: SERVER_ID });
      await run.playback({ type: 'started', key: ID.general, source: SERVER_ID, session: 1 });
      await run.open({ key: ID.general, source: SERVER_ID, variant: ID.general4k });
      await run.playback({ type: 'started', key: ID.general, source: SERVER_ID, session: 2 });
      await run.playback({ type: 'stopped', key: ID.general, source: SERVER_ID, session: 1, position: 900, replacedBy: 2 });
      await run.playback({ type: 'progress', key: ID.general, source: SERVER_ID, session: 2, position: 905 });
      await run.until(() => reports(fake).length === 4);
      expect(reports(fake).map((r) => [kind(r.path), r.body.MediaSourceId, r.body.PlaySessionId])).toEqual([
        ['', ID.general, 'play-1'], ['', ID.general4k, 'play-2'], ['Stopped', ID.general, 'play-1'], ['Progress', ID.general4k, 'play-2'],
      ]);
    });
  });

  // The late `stopped` of the opening that ended takes the film just handed over for its own: that one is told stopped, then nothing.
  test('a film opened again after it played to its end is reported as a new playing', async () => {
    const fake = fakeJellyfin();
    await watch(viewer(fake), async (run) => {
      const tell = await opened(run, ID.garden);
      await tell('started');
      await tell('ended', { position: 119 });
      // The viewer chooses it again in the history; the player then puts the first opening away.
      await run.open({ key: ID.garden, source: SERVER_ID });
      await tell('stopped', { position: 119 });
      await tell('started', { session: 2 });
      await tell('progress', { session: 2, position: 10 });
      await run.settle();
      const told = reports(fake).map((r) => [kind(r.path), r.body.PlaySessionId]);
      expect(told).toEqual([['', 'play-1'], ['Stopped', 'play-1'], ['', 'play-2'], ['Progress', 'play-2']]);
    });
  });

  test('a signed-out viewer\'s film reports nothing', async () => {
    const fake = fakeJellyfin();
    await watch({ fetch: fake.fetch, ...fake.signedOut() }, async (run) => {
      await run.playback({ type: 'started', key: ID.charade, source: SERVER_ID });
      await run.playback({ type: 'stopped', key: ID.charade, source: SERVER_ID, position: 100 });
      expect(fake.requests).toEqual([]);
    });
  });
});

describe('a stream that did not begin', () => {
  test('a file that did not play is asked for again as a converted stream and put in its place, once', async () => {
    const fake = fakeJellyfin();
    await watch(viewer(fake), async (run) => {
      const tell = await opened(run);
      await tell('failed');
      await run.until(() => run.replaced.length === 1);
      expect(run.replaced[0].session).toBe(1);
      expect(run.replaced[0].film.key).toBe(ID.charade);
      expect(new URL(run.replaced[0].film.url).pathname).toBe(`/videos/${ID.charade}/master.m3u8`);
      expect(infos(fake).map((r) => [r.body.EnableDirectPlay, r.body.EnableDirectStream])).toEqual([[true, true], [false, false]]);
      expect(run.opened).toEqual([]);

      // It fails again, the old opening or the new one: the viewer sees it, nothing more is tried.
      await tell('failed');
      await run.playback({ type: 'failed', key: ID.charade, source: SERVER_ID, session: 2 });
      await run.settle();
      expect(run.replaced.length).toBe(1);
      expect(infos(fake).length).toBe(2);

      // The stream put in reports as itself.
      await tell('stopped', { position: 0, replacedBy: 2 });
      await run.playback({ type: 'started', key: ID.charade, source: SERVER_ID, session: 2, replaces: 1 });
      await run.until(() => reports(fake).length === 2);
      const told = reports(fake).map((r) => [kind(r.path), r.body.PlayMethod, r.body.PlaySessionId]);
      expect(told).toEqual([['Stopped', 'DirectPlay', 'play-1'], ['', 'Transcode', 'play-2']]);
    });
  });

  test('a converted stream that did not begin is asked for once more as it was', async () => {
    const fake = fakeJellyfin();
    await watch(viewer(fake, { quality: 1_500_000 }), async (run) => {
      const tell = await opened(run);
      await tell('failed');
      await run.until(() => run.replaced.length === 1);
      expect(infos(fake).map((r) => r.body.EnableDirectPlay)).toEqual([true, true]);
      expect(new URL(run.replaced[0].film.url).searchParams.get('PlaySessionId')).toBe('play-2');
    });
  });

  test('a film that cannot be had again is left to the player: nothing is put in', async () => {
    const fake = fakeJellyfin();
    await watch(viewer(fake), async (run) => {
      const tell = await opened(run);
      fake.fail('network');
      await tell('failed');
      await run.until(() => run.log.some((line) => line.level === 'warn' && line.text.includes('replace')));
      expect(run.replaced).toEqual([]);
    });
  });
});

describe('the pages after a film', () => {
  const underWay = (run: Run, page: Awaited<ReturnType<Run['mount']>>) =>
    page.find('shelf', run.strings['home.continue']).kids.filter((k) => k.tag === 'fp-card').map((c) => c.props.title);
  const asked = (fake: Fake) => fake.sent('GET', '/UserItems/Resume').length;

  test('after a film is closed the home page on screen asks the server again and shows how far it was watched', async () => {
    const fake = fakeJellyfin();
    await watch(viewer(fake), async (run) => {
      const page = await run.mount();
      await run.until(() => underWay(run, page).length === 1);
      expect(asked(fake)).toBe(1);

      const tell = await opened(run);
      await tell('started');
      await tell('stopped', { position: 1050 });
      await run.until(() => underWay(run, page).length === 2);
      expect(underWay(run, page)).toEqual(['Charade', 'His Girl Friday']);
      expect(page.find('card', 'Charade').props.progress).toBe(0.25);
      expect(asked(fake)).toBe(2);
      // The shelves stayed where they were while the server was asked.
      expect(page.query('spinner')).toBeNull();
    });
  });

  test('after a film is closed its page on screen offers to go on from where it was left', async () => {
    const fake = fakeJellyfin();
    await watch(viewer(fake), async (run) => {
      const s = run.strings;
      const page = await run.mount({ kind: 'search', query: 'Charade' });
      await page.press(await run.until(() => page.find('card', 'Charade')));
      await page.press(await run.until(() => page.find('button', s['play.play'])));
      await run.until(() => run.opened[0]);
      await run.playback({ type: 'started', key: ID.charade, source: SERVER_ID });
      await run.playback({ type: 'stopped', key: ID.charade, source: SERVER_ID, position: 1050 });
      await run.until(() => page.find('button', s['play.resume'].replace('{time}', '17:30')));
      expect(page.find('button', s['play.restart'])).toBeTruthy();
      // No bar: the button names the place, and the facts what is left.
      expect(page.query('progress')).toBeNull();
      expect(page.find('detail', 'Charade').props.facts).toContainEqual({ text: s['play.left'].replace('{time}', s['time.minutes'].replace('{m}', '53')), tone: 'muted' });
    });
  });

  test('a stream that gave way to another of the same film is reported stopped, and the home page is not asked again', async () => {
    const fake = fakeJellyfin();
    await watch(viewer(fake), async (run) => {
      const page = await run.mount();
      await run.until(() => underWay(run, page).length === 1);
      const tell = await opened(run);
      await tell('started');
      await tell('stopped', { position: 1050, replacedBy: 2 });
      await run.settle();
      expect(reports(fake).map((r) => kind(r.path))).toEqual(['', 'Stopped']);
      // The viewer is still watching: the page stays as it is until they leave the film.
      expect(asked(fake)).toBe(1);
      expect(underWay(run, page)).toEqual(['His Girl Friday']);
    });
  });

  test('an episode watched to its end moves "Next up" on to the one after it', async () => {
    const fake = fakeJellyfin();
    await watch(viewer(fake), async (run) => {
      const page = await run.mount();
      const next = () => page.find('shelf', run.strings['home.next_up']).kids.filter((k) => k.tag === 'fp-card').map((c) => c.props.subtitle);
      await run.until(() => next().length === 1);
      expect(next()).toEqual(['S1 E2 · Getting Settled']);

      const tell = await opened(run, ID.s1e2);
      await tell('started');
      await tell('ended', { position: 1559 });
      await run.until(() => next()[0] === 'S2 E1 · Jed Gets the Misery');
      await tell('stopped', { position: 1559 });
      await run.settle();
      expect(reports(fake).map((r) => kind(r.path))).toEqual(['', 'Stopped']);
    });
  });
});
