// The page of a film and of a series on the pretend server of `fake-jellyfin.ts`: the pickers and what the player
// is handed for each choice, resuming, the marks, the seasons and the episode to watch next.

import { describe, expect, test } from 'bun:test';
import { startPlugin } from '@frameplayer/plugin/test';
import { fakeJellyfin, ID, SERVER, SERVER_ID, TICKS, USER, type Fake } from './fake-jellyfin';

type Run = Awaited<ReturnType<typeof startPlugin>>;
type Surface = Awaited<ReturnType<Run['mount']>>;
type Node = ReturnType<Surface['find']>;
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
const cardsIn = (node: Node) => node.kids.filter((k) => k.tag === 'fp-card');
const infos = (fake: Fake) => fake.sent('POST', /\/PlaybackInfo$/);

/** The page of a title, reached as a viewer reaches it: the search, then its card. */
async function titlePage(run: Run, name: string): Promise<Surface> {
  const page = await run.mount({ kind: 'search', query: name });
  await page.press(await run.until(() => page.find('card', name)));
  // The card's own picture and name stand first; the page is there when the server's facts are.
  await run.until(() => page.find('detail', name).props.facts);
  return page;
}

/** Presses a button once it is free, and gives the film the player was handed for it. */
/** Presses a button by its words, or by its name for a screen reader when it is an icon alone. */
async function press(run: Run, page: Surface, label: string) {
  const before = run.opened.length;
  await page.press(await run.until(() => page.find('button', (b) => (b.text === label || b.props.label === label) && b.props.busy !== true)));
  return run.until(() => run.opened[before]);
}

const choose = (page: Surface, label: string, value: string) => page.choose(page.find('select', label), value);

describe('a film', () => {
  test('what the card showed stands with a way back while the page is asked for, and the name over it is the plugin\'s', async () => {
    const fake = fakeJellyfin();
    await watch(viewer(fake), async (run) => {
      const page = await run.mount({ kind: 'search', query: 'Charade' });
      const card = await run.until(() => page.find('card', 'Charade'));
      fake.slow(/\/Items\/[^/]+$/, 300);
      await page.press(card);
      const first = await run.until(() => page.find('detail', 'Charade'));
      expect(first.props).toMatchObject({ title: 'Charade', image: card.props.image, back: run.strings.back });
      expect(first.props.facts).toBeUndefined();
      expect(first.kids.map((k) => k.tag)).toEqual(['fp-spinner']);
      expect(page.title).toBe(run.strings['section.library']);

      await run.until(() => page.find('detail', 'Charade').props.facts);
      expect(page.query('spinner', run.strings.loading)).toBeNull();
      expect(page.title).toBe(run.strings['section.library']);
    });
  });

  test('a film plays as the file it is, with its chapters, the subtitle file beside it and the sign-in in its headers', async () => {
    const fake = fakeJellyfin();
    await watch(viewer(fake), async (run) => {
      const s = run.strings;
      const page = await titlePage(run, 'Charade');
      const detail = page.find('detail', 'Charade');
      // How long and how good a picture, then whom it is for and how it is rated.
      expect(detail.props.facts).toEqual(['1963', 'Comedy, Mystery', '1 h 10 min', '1080p', 'NR', { text: '7.7', icon: 'star', label: s['fact.rating'] }]);
      expect(detail.props.text).toBe('About Charade.');
      // One version: no picker for it. The soundtrack and the subtitles as the server has them.
      expect(page.query('select', s['pick.version'])).toBeNull();
      const soundtracks = [{ value: '2', label: 'English - AAC - Stereo - Default' }, { value: '3', label: 'Russian - AAC - Stereo' }];
      // The soundtrack and the subtitles are small buttons beside Play, each under its icon.
      expect(page.find('select', s['pick.audio']).props).toMatchObject({ value: '2', choices: soundtracks, compact: true, icon: 'audio' });
      expect(page.find('select', s['pick.subtitles']).props).toMatchObject({ compact: true, icon: 'subs' });
      // Its wide picture across the top of the page.
      expect(detail.props.backdrop).toContain(`/Items/${ID.charade}/Images/Backdrop?tag=backdrop-${ID.charade}`);
      expect(page.find('select', s['pick.subtitles']).props).toMatchObject({
        value: 'auto',
        choices: [
          { value: 'auto', label: s['pick.auto'] }, { value: 'off', label: s['pick.off'] },
          { value: '1', label: 'English - SUBRIP' }, { value: '4', label: 'Russian - SUBRIP - External' },
        ],
      });
      expect(page.query('button', s['play.restart'])).toBeNull();

      const film = await press(run, page, s['play.play']);
      expect(film).toMatchObject({ key: ID.charade, source: SERVER_ID, title: 'Charade (1963)' });
      const url = new URL(film.url);
      expect(url.origin + url.pathname).toBe(`${SERVER}/Videos/${ID.charade}/stream.mkv`);
      const query = { static: 'true', mediaSourceId: ID.charade, deviceId: 'device-1', playSessionId: 'play-1', tag: 'etag-charade' };
      expect(Object.fromEntries(url.searchParams)).toEqual(query);
      expect(film.url).not.toContain('token-1');
      expect(film.headers).toEqual({ Authorization: expect.stringContaining('Token="token-1"') });
      // Nothing chosen: the tracks are the player's to decide, by what it remembers.
      expect(film.audio).toBeUndefined();
      expect(film.subtitle).toBeUndefined();
      const beside = `${SERVER}/Videos/${ID.charade}/${ID.charade}/Subtitles/4/0/Stream.srt`;
      expect(film.subtitles).toEqual([{ url: beside, title: 'Russian - SUBRIP - External', lang: 'rus' }]);
      expect(film.chapters).toEqual([{ start: 0, title: 'Part 1' }, { start: 1400, title: 'Part 2' }, { start: 2800, title: 'Part 3' }]);
      const absent = ['variant', 'variants', 'resume', 'startAt', 'episodes', 'group', 'skip'] as const;
      for (const name of absent) expect(film[name], name).toBeUndefined();

      const asked = infos(fake)[0];
      expect(asked.path).toBe(`/Items/${ID.charade}/PlaybackInfo`);
      expect(asked.body).toMatchObject({ UserId: USER.id, MaxStreamingBitrate: 400_000_000, EnableDirectPlay: true, EnableDirectStream: true });
      // The version is always named: the server reads a choice of tracks only beside it.
      expect(asked.body.MediaSourceId).toBe(ID.charade);
      for (const name of ['AudioStreamIndex', 'SubtitleStreamIndex']) expect(asked.body[name], name).toBeUndefined();
      // What the player decodes, in the server's terms.
      const decodes = { Type: 'Video', VideoCodec: 'h264,hevc,av1,vp9', AudioCodec: 'aac,opus,flac,ac3,eac3' };
      expect(asked.body.DeviceProfile.DirectPlayProfiles[0]).toEqual(decodes);
      expect(run.toasts).toEqual([]);
    });
  });

  test('a soundtrack chosen is the player\'s audio track by its place among the film\'s soundtracks', async () => {
    const fake = fakeJellyfin();
    await watch(viewer(fake), async (run) => {
      const s = run.strings;
      const page = await titlePage(run, 'Charade');
      await choose(page, s['pick.audio'], '3');
      const film = await press(run, page, s['play.play']);
      // The server's stream 3 is the second soundtrack.
      expect(film.audio).toBe(2);
      expect(film.subtitle).toBeUndefined();
      expect(infos(fake)[0].body.AudioStreamIndex).toBe(3);

      // The file's own soundtrack, chosen by hand, is named too.
      await choose(page, s['pick.audio'], '2');
      expect((await press(run, page, s['play.play'])).audio).toBe(1);
    });
  });

  test('subtitles switched off, a track of the film\'s own and the file beside it each reach the player', async () => {
    const fake = fakeJellyfin();
    await watch(viewer(fake), async (run) => {
      const s = run.strings;
      const page = await titlePage(run, 'Charade');

      await choose(page, s['pick.subtitles'], 'off');
      const off = await press(run, page, s['play.play']);
      expect(off.subtitle).toBe(false);
      expect(infos(fake)[0].body.SubtitleStreamIndex).toBe(-1);

      // The film's own tracks are counted first, then the files: the server's stream 4 is the second.
      await choose(page, s['pick.subtitles'], '4');
      const beside = await press(run, page, s['play.play']);
      expect(beside.subtitle).toBe(2);
      expect(beside.subtitles?.map((file) => file.url)).toEqual([`${SERVER}/Videos/${ID.charade}/${ID.charade}/Subtitles/4/0/Stream.srt`]);
      expect(infos(fake)[1].body.SubtitleStreamIndex).toBe(4);

      await choose(page, s['pick.subtitles'], '1');
      const inside = await press(run, page, s['play.play']);
      expect(inside.subtitle).toBe(1);
      expect(inside.subtitles?.length).toBe(1);

      await choose(page, s['pick.subtitles'], 'auto');
      const auto = await press(run, page, s['play.play']);
      expect(auto.subtitle).toBeUndefined();
      expect(infos(fake)[3].body.SubtitleStreamIndex).toBeUndefined();
    });
  });

  test('a version chosen is the film\'s variant, and the other one is offered in the player', async () => {
    const fake = fakeJellyfin();
    await watch(viewer(fake), async (run) => {
      const s = run.strings;
      const page = await titlePage(run, 'The General');
      const versions = [{ id: ID.general, label: 'The General · 1080p' }, { id: ID.general4k, label: 'Restored · 4K' }];
      const choices = versions.map((v) => ({ value: v.id, label: v.label }));
      expect(page.find('select', s['pick.version']).props).toMatchObject({ value: ID.general, choices });
      // One soundtrack, no subtitles: no pickers for them.
      expect(page.query('select', s['pick.audio'])).toBeNull();
      expect(page.query('select', s['pick.subtitles'])).toBeNull();

      const first = await press(run, page, s['play.play']);
      expect(first).toMatchObject({ variant: ID.general, variants: versions });
      expect(new URL(first.url).searchParams.get('mediaSourceId')).toBe(ID.general);
      expect(infos(fake)[0].body.MediaSourceId).toBe(ID.general);

      await choose(page, s['pick.version'], ID.general4k);
      const restored = await press(run, page, s['play.play']);
      expect(restored).toMatchObject({ key: ID.general, variant: ID.general4k, variants: versions });
      expect(new URL(restored.url).searchParams.get('mediaSourceId')).toBe(ID.general4k);
      expect(new URL(restored.url).searchParams.get('tag')).toBe('etag-general-4k');
      expect(infos(fake)[1].body.MediaSourceId).toBe(ID.general4k);
    });
  });

  test('a film the critics did not like has its score under a green splash', async () => {
    const fake = fakeJellyfin();
    await watch(viewer(fake), async (run) => {
      const page = await titlePage(run, 'The Gold Rush');
      const facts = page.find('detail', 'The Gold Rush').props.facts;
      const critics = facts.find((f: unknown) => typeof f === 'object' && (f as { label?: string }).label === run.strings['fact.critics_name']);
      expect(critics).toMatchObject({ text: '45%' });
      expect(critics.glyph.map((shape: { fill: string }) => shape.fill)).toEqual(['#62a52b']);
      expect(critics.tone).toBeUndefined();
    });
  });

  test('a film under way resumes from where it was left, or plays from the beginning', async () => {
    const fake = fakeJellyfin();
    await watch(viewer(fake), async (run) => {
      const s = run.strings;
      const page = await titlePage(run, 'His Girl Friday');
      // The critics' score in words, the tagline in quotation marks as the description's first paragraph.
      const detail = page.find('detail', 'His Girl Friday');
      // Rotten Tomatoes' score: a drawing in colours of its own (a red tomato for a film the critics liked), its name
      // under the pointer, and the number in the line's colour.
      const critics = detail.props.facts.find((f: unknown) => typeof f === 'object' && (f as { label?: string }).label === s['fact.critics_name']);
      expect(critics).toMatchObject({ text: '99%' });
      expect(critics.glyph.map((shape: { fill: string }) => shape.fill)).toEqual(['#e5392d', '#3f9d3c']);
      for (const shape of critics.glyph) expect(shape.d).toStartWith('M');
      expect(critics.tone).toBeUndefined();
      expect(detail.props.text).toStartWith('“She learned about men from him!”\n\n');
      // No bar of its own: how far it was left is a line along the button that goes on.
      expect(page.query('progress')).toBeNull();
      expect(page.find('button', (b) => b.props.kind === 'primary').props.progress).toBeCloseTo(600 / 5520, 5);
      const left = s['time.hours_minutes'].replace('{h}', '1').replace('{m}', '22');
      // What is left is the Resume button's to say, under the pointer: not a line of its own nor a fact.
      expect(detail.props.facts.some((f: unknown) => JSON.stringify(f).includes(left))).toBe(false);
      expect(page.query('text', (x) => x.text.includes(left))).toBeNull();
      expect(page.find('button', (b) => b.props.progress !== undefined).props.tip).toBe(s['play.left'].replace('{time}', left));
      const resume = s['play.resume'].replace('{time}', '10:00');

      const resumed = await press(run, page, resume);
      expect(resumed.resume).toEqual({ position: 600, updatedAt: Date.parse(fake.mark(ID.friday).LastPlayedDate!) });
      expect(resumed.startAt).toBeUndefined();

      // Starting over is an icon alone, round and filled beside the button that goes on, named for a screen reader: an
      // arrow going round, drawn by the plugin, with the player's `start` where shapes are not drawn.
      const over = page.find('button', (b) => b.props.label === s['play.restart']);
      expect(over.text).toBe('');
      expect(over.props).toMatchObject({ icon: 'start', size: 'l', kind: 'primary' });
      expect(over.props.glyph.map((shape: { d: string }) => shape.d.slice(0, 7))).toEqual(['M12 4.4', 'M12.6 2']);
      const restarted = await press(run, page, s['play.restart']);
      expect(restarted.startAt).toBe(0);
      expect(restarted.resume).toBeUndefined();
      // Where to begin is the player's: the server is asked for the film from its start either way.
      expect(infos(fake).map((r) => r.body.StartTimeTicks)).toEqual([0, 0]);
    });
  });

  test('a film the server no longer has, or does not let this account play, is said so', async () => {
    for (const [status, key] of [[404, 'error.gone'], [403, 'error.forbidden']] as const) {
      const fake = fakeJellyfin();
      await watch(viewer(fake), async (run) => {
        const page = await titlePage(run, 'Charade');
        fake.fail(status, /PlaybackInfo$/);
        await page.press(page.find('button', run.strings['play.play']));
        await run.until(() => run.toasts.includes(run.strings[key]));
      });
    }
  });

  test('the marks stand at the end of the title\'s line, and a press changes what the server keeps', async () => {
    const fake = fakeJellyfin();
    await watch(viewer(fake), async (run) => {
      const s = run.strings;
      const page = await titlePage(run, 'Charade');
      const marked = (method: string, kind: string) => fake.sent(method, `/User${kind}Items/${ID.charade}`);
      const on = () => Object.fromEntries((page.find('detail').props.actions as any[]).map((a) => [a.id, a.on]));

      // Named in a word that stays the same, set or not; no buttons for them in the row that plays.
      expect(page.find('detail').props.actions).toEqual([
        { id: 'watched', icon: 'check', label: s['mark.watched_short'], on: false, busy: false },
        { id: 'favorite', icon: 'heart', label: s['mark.favorite_short'], on: false, busy: false },
      ]);
      expect(page.query('button', s['mark.watched_short'])).toBeNull();

      await page.action('detail', 'watched');
      await run.until(() => on().watched === true);
      expect(fake.mark(ID.charade).Played).toBe(true);
      expect(marked('POST', 'Played').map((r) => r.query)).toEqual([{ userId: USER.id }]);

      await page.action('detail', 'watched');
      await run.until(() => on().watched === false);
      expect(fake.mark(ID.charade).Played).toBe(false);
      expect(marked('DELETE', 'Played').length).toBe(1);

      await page.action('detail', 'favorite');
      await run.until(() => on().favorite === true);
      expect(fake.mark(ID.charade).IsFavorite).toBe(true);
      expect(marked('POST', 'Favorite').length).toBe(1);

      await page.action('detail', 'favorite');
      await run.until(() => on().favorite === false);
      expect(fake.mark(ID.charade).IsFavorite).toBe(false);
      expect(marked('DELETE', 'Favorite').length).toBe(1);
      expect(run.toasts).toEqual([]);
    });
  });

  test('a mark the server did not take is said in a notice, and it stays as it was', async () => {
    const fake = fakeJellyfin();
    await watch(viewer(fake), async (run) => {
      const s = run.strings;
      const page = await titlePage(run, 'Charade');
      fake.fail(500, /^\/UserFavoriteItems\//);
      await page.action('detail', 'favorite');
      await run.until(() => run.toasts.length);
      expect(run.toasts).toEqual([s['error.unreachable']]);
      expect((page.find('detail').props.actions as any[])[1]).toMatchObject({ id: 'favorite', on: false });
      expect(fake.mark(ID.charade).IsFavorite).toBe(false);
    });
  });

  test('a film the server has no stream of, or does not answer about, is said in a notice and nothing is opened', async () => {
    const fake = fakeJellyfin();
    await watch(viewer(fake), async (run) => {
      const s = run.strings;
      const page = await titlePage(run, 'Charade');
      const play = () => run.until(() => page.find('button', (b) => b.text === s['play.play'] && b.props.busy !== true));

      fake.noStream.add(ID.charade);
      await page.press(await play());
      await run.until(() => run.toasts.length === 1);
      fake.noStream.clear();
      fake.fail('network', /\/PlaybackInfo$/);
      await page.press(await play());
      await run.until(() => run.toasts.length === 2);
      expect(run.toasts).toEqual([s['error.no_stream'], s['error.unreachable']]);
      expect(run.opened).toEqual([]);

      fake.mend();
      expect((await press(run, page, s['play.play'])).key).toBe(ID.charade);
    });
  });

  test('titles alike are offered under a film, each the way to its own page', async () => {
    const fake = fakeJellyfin();
    await watch(viewer(fake), async (run) => {
      const page = await titlePage(run, 'Charade');
      const shelf = await run.until(() => page.find('shelf', run.strings['title.similar']));
      expect(cardsIn(shelf).map((c) => c.props.title)).toEqual(['The General', 'His Girl Friday', 'The Gold Rush']);
      await page.press(cardsIn(shelf)[1]);
      await run.until(() => page.find('detail', 'His Girl Friday'));
      await page.fire('detail', 'back');
      // Back at the first film, its shelf as it was and not asked for again.
      expect(cardsIn(page.find('shelf', run.strings['title.similar'])).length).toBe(3);
      await run.settle();
      expect(fake.sent('GET', `/Items/${ID.charade}/Similar`).length).toBe(1);
    });
  });

  test('under a quality limit the film plays as the server\'s converted stream', async () => {
    const fake = fakeJellyfin();
    await watch(viewer(fake, { quality: 1_500_000 }), async (run) => {
      const page = await titlePage(run, 'Charade');
      const film = await press(run, page, run.strings['play.play']);
      expect(new URL(film.url).pathname).toBe(`/videos/${ID.charade}/master.m3u8`);
      const most = { MaxStreamingBitrate: 1_500_000, MaxStaticBitrate: 1_500_000 };
      expect(infos(fake)[0].body).toMatchObject({ MaxStreamingBitrate: 1_500_000, DeviceProfile: most });
    });
  });

  // The server reads `AudioStreamIndex` only with `MediaSourceId`, which the page sends only for a version chosen: the default soundtrack plays.
  test('under a quality limit the soundtrack chosen on the page is the one in the converted stream', async () => {
    const fake = fakeJellyfin();
    await watch(viewer(fake, { quality: 1_500_000 }), async (run) => {
      const page = await titlePage(run, 'Charade');
      await choose(page, run.strings['pick.audio'], '3');
      const film = await press(run, page, run.strings['play.play']);
      expect(new URL(film.url).searchParams.get('AudioStreamIndex')).toBe('3');
    });
  });
});

describe('a series', () => {
  const SERIES = 'The Beverly Hillbillies';
  const episodes = (page: Surface, run: Run) => cardsIn(page.find('list', run.strings['series.episodes']));

  test('a series opens on its first season with something unwatched, and the tabs go through the seasons', async () => {
    const fake = fakeJellyfin();
    await watch(viewer(fake), async (run) => {
      const s = run.strings;
      const page = await titlePage(run, SERIES);
      const tabs = await run.until(() => page.find('tabs', s['series.seasons']));
      const seasons = [{ value: ID.specials, label: 'Specials' }, { value: ID.season1, label: 'Season 1' }, { value: ID.season2, label: 'Season 2' }];
      expect(tabs.props.choices).toEqual(seasons);
      expect(tabs.props.value).toBe(ID.season1);
      expect(page.find('detail', SERIES).props.facts).toEqual(['1962 – 1971', 'Comedy', 'TV-G', { text: '6.9', icon: 'star', label: run.strings['fact.rating'] }]);
      await run.until(() => episodes(page, run).length === 2);
      expect(episodes(page, run).map((c) => [c.props.id, c.props.title, c.props.subtitle, c.props.watched])).toEqual([
        [ID.s1e1, '1. The Clampetts Strike Oil', '26 min', true], [ID.s1e2, '2. Getting Settled', '26 min', undefined],
      ]);

      await page.choose(tabs, ID.season2);
      await run.until(() => episodes(page, run)[0]?.props.id === ID.s2e1);
      expect(episodes(page, run).map((c) => c.props.title)).toEqual(['1. Jed Gets the Misery', '2. Hair-Raising Holiday']);
      expect(fake.sent('GET', `/Shows/${ID.series}/Episodes`).map((r) => r.query.seasonId)).toEqual([ID.season1, ID.season2]);

      // Back at a season already read: drawn from what is kept.
      await page.choose(page.find('tabs', s['series.seasons']), ID.season1);
      expect(episodes(page, run).length).toBe(2);
      await run.settle();
      expect(fake.sent('GET', `/Shows/${ID.series}/Episodes`).length).toBe(2);
    });
  });

  test('the button over a series plays the episode the server names next', async () => {
    const fake = fakeJellyfin();
    await watch(viewer(fake), async (run) => {
      const page = await titlePage(run, SERIES);
      const film = await press(run, page, run.strings['play.play_episode'].replace('{code}', 'S1 E2'));
      expect(film).toMatchObject({ key: ID.s1e2, title: `${SERIES} — S1 E2 — Getting Settled`, group: ID.season1 });
      expect(fake.sent('GET', '/Shows/NextUp')[0].query).toMatchObject({ seriesId: ID.series, limit: '1', enableResumable: 'true' });
    });
  });

  test('an episode left in its middle is the one to continue', async () => {
    const fake = fakeJellyfin();
    fake.setMark(ID.s1e2, { PlaybackPositionTicks: 300 * TICKS });
    await watch(viewer(fake), async (run) => {
      const page = await titlePage(run, SERIES);
      const film = await press(run, page, run.strings['play.continue_episode'].replace('{code}', 'S1 E2'));
      expect(film.key).toBe(ID.s1e2);
      expect(film.resume?.position).toBe(300);
    });
  });

  test('a series seen to its end, of which the server names nothing next, still plays from its first episode', async () => {
    const fake = fakeJellyfin();
    fake.setPlayed(ID.series, true);
    await watch(viewer(fake), async (run) => {
      const page = await titlePage(run, SERIES);
      // The first of the series itself, not the special listed before it.
      const film = await press(run, page, run.strings['play.play_episode'].replace('{code}', 'S1 E1'));
      expect(film.key).toBe(ID.s1e1);
      // Nothing unwatched: the page opens on the first season, not on the specials.
      expect(page.find('tabs', run.strings['series.seasons']).props.value).toBe(ID.season1);
    });
  });

  test('an episode opens with the whole series as its queue, without the specials, and its season as its group', async () => {
    const fake = fakeJellyfin();
    await watch(viewer(fake), async (run) => {
      const page = await titlePage(run, SERIES);
      await page.choose(await run.until(() => page.find('tabs', run.strings['series.seasons'])), ID.season2);
      await page.press(await run.until(() => page.find('card', '1. Jed Gets the Misery')));
      const film = await run.until(() => run.opened[0]);
      expect(film).toMatchObject({ key: ID.s2e1, source: SERVER_ID, title: `${SERIES} — S2 E1 — Jed Gets the Misery`, group: ID.season2 });
      expect(film.episodes).toEqual([
        { key: ID.s1e1, title: 'S1 E1 · The Clampetts Strike Oil' }, { key: ID.s1e2, title: 'S1 E2 · Getting Settled' },
        { key: ID.s2e1, title: 'S2 E1 · Jed Gets the Misery' }, { key: ID.s2e2, title: 'S2 E2 · Hair-Raising Holiday' },
      ]);
      expect(film.variants).toBeUndefined();
    });
  });

  test('a special opens with the specials in its queue', async () => {
    const fake = fakeJellyfin();
    await watch(viewer(fake), async (run) => {
      const page = await titlePage(run, SERIES);
      await page.choose(await run.until(() => page.find('tabs', run.strings['series.seasons'])), ID.specials);
      await page.press(await run.until(() => page.find('card', '1. Behind the Scenes')));
      const film = await run.until(() => run.opened[0]);
      expect(film.group).toBe(ID.specials);
      expect(film.episodes?.map((e) => e.key)).toEqual([ID.special, ID.s1e1, ID.s1e2, ID.s2e1, ID.s2e2]);
    });
  });

  test('a series marked as watched has every episode ticked, and the page says so at once', async () => {
    const fake = fakeJellyfin();
    await watch(viewer(fake), async (run) => {
      const s = run.strings;
      const page = await titlePage(run, SERIES);
      await run.until(() => episodes(page, run).length === 2);
      await page.action('detail', 'watched');
      await run.until(() => (page.find('detail').props.actions as any[])[0].on === true);
      expect(fake.sent('POST', `/UserPlayedItems/${ID.series}`).length).toBe(1);
      for (const id of [ID.special, ID.s1e1, ID.s1e2, ID.s2e1, ID.s2e2]) expect(fake.mark(id).Played, id).toBe(true);
      await run.until(() => episodes(page, run).every((c) => c.props.watched === true));
      // Nothing is next any more: the button offers the first episode.
      await run.until(() => page.find('button', s['play.play_episode'].replace('{code}', 'S1 E1')));
    });
  });
});
