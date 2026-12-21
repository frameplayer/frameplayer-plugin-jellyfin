// The pages of a title against a real Jellyfin server: a film's page, its pickers and marks, a series' seasons.
// Skipped unless a server is named:
//
//   dev/jellyfin-up.sh
//   JELLYFIN_URL=http://127.0.0.1:8096 JELLYFIN_USER=demo JELLYFIN_PASS=demo bun test tests/title.live.test.ts
//
// It sets marks and a place in films of the account it is given, and takes them back: use a server made for it.

import { afterEach, beforeAll, beforeEach, describe, expect, test } from 'bun:test';
import { startPlugin } from '@frameplayer/plugin/test';

const URL_ = process.env.JELLYFIN_URL?.replace(/\/+$/, '');
const live = URL_ ? describe : describe.skip;

const DEVICE = 'frameplayer-title-test';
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

type Run = Awaited<ReturnType<typeof startPlugin>>;
type Surface = Awaited<ReturnType<Run['mount']>>;

live('the pages of a title', () => {
  let token = '';
  let userId = '';
  let serverId = '';
  let run: Run;

  const server = async (path: string, init: RequestInit = {}) => {
    const answer = await fetch(URL_ + path, { ...init, headers: { Authorization: `${AUTH}, Token="${token}"`, 'Content-Type': 'application/json', ...init.headers } });
    const text = await answer.text();
    if (!answer.ok) throw new Error(`${path}: ${answer.status} ${text.slice(0, 200)}`);
    return text ? JSON.parse(text) : null;
  };
  const one = async (kind: string, words: string) => {
    const found = (await server(`/Items?userId=${userId}&recursive=true&includeItemTypes=${kind}&searchTerm=${encodeURIComponent(words)}`)).Items as any[];
    expect(found.length, `${kind} "${words}"`).toBeGreaterThan(0);
    return found[0];
  };
  const userData = async (id: string) => (await server(`/Items/${id}?userId=${userId}`)).UserData;
  const unplayed = (id: string) => server(`/UserPlayedItems/${id}?userId=${userId}`, { method: 'DELETE' });
  const unfavorite = (id: string) => server(`/UserFavoriteItems/${id}?userId=${userId}`, { method: 'DELETE' });

  /** The page of an item, reached as a viewer reaches it: the search, then its card. */
  const pageOf = async (item: { Id: string; Name: string }): Promise<Surface> => {
    const page = await run.mount({ kind: 'search', query: item.Name });
    const card = await run.until(() => page.find('card', (c: any) => c.props.id === item.Id), { timeout: 10_000 });
    await page.press(card);
    // The card's own picture and name stand first; the page is there when the server's facts are.
    await run.until(() => page.find('detail').props.facts, { timeout: 10_000 });
    return page;
  };
  /** A mark of the title, one of the round buttons at the end of its line. */
  const act = (page: Surface, id: string) => (page.find('detail').props.actions as any[]).find((a) => a.id === id);
  const errors = (page: Surface) => page.all('message').filter((m: any) => m.props.kind === 'error');

  beforeAll(async () => {
    serverId = (await (await fetch(`${URL_}/System/Info/Public`)).json()).Id;
    const signed = await server('/Users/AuthenticateByName', { method: 'POST', body: JSON.stringify({ Username: process.env.JELLYFIN_USER, Pw: process.env.JELLYFIN_PASS }) });
    token = signed.AccessToken;
    userId = signed.User.Id;
  });
  // A run for each test: what it opened is then `run.opened[0]`.
  beforeEach(async () => {
    run = await startPlugin({
      fetch: (url, init) => fetch(url, init),
      origins: [new URL(URL_!).origin],
      storage: { account: { server: URL_, serverId, serverName: 'live', deviceId: DEVICE, userId, userName: 'live' }, deviceId: DEVICE, prefs: {} },
      secrets: { token },
      capabilities: CAPABILITIES,
    });
  });
  afterEach(async () => {
    await run?.stop();
  });

  test('a film has its facts and a Play button, which plays it', async () => {
    const movie = await one('Movie', 'Charade');
    await unplayed(movie.Id);
    const page = await pageOf(movie);
    const detail = page.find('detail');
    expect(detail.props.title).toBe('Charade');
    expect(detail.props.facts).toContain('1963');
    expect(detail.props.text.length).toBeGreaterThan(20);
    expect(detail.props.image).toContain(`/Items/${movie.Id}/Images/Primary`);
    expect(detail.props.back).toBe(run.strings.back);
    // The tagline opens the description, a paragraph of its own.
    expect(detail.props.text).toStartWith('“Is anyone really who they seem to be?”\n\n');
    // One version: nothing to choose.
    expect(page.query('select', run.strings['pick.version'])).toBeNull();
    expect(page.query('button', run.strings['play.restart'])).toBeNull();
    expect(page.all('button').filter((b: any) => b.props.kind === 'primary').length).toBe(1);

    await page.press('button', run.strings['play.play']);
    await run.until(() => run.opened.length, { timeout: 10_000 });
    expect(run.opened[0].key).toBe(movie.Id);
    expect(run.opened[0].source).toBe(serverId);
    expect(run.opened[0].variant).toBeUndefined();
    expect(run.opened[0].audio).toBeUndefined();
    expect(run.toasts).toEqual([]);
    expect(run.errors).toEqual([]);
  });

  test('a film with two versions has a Version picker, and the chosen one is played', async () => {
    const movie = await one('Movie', 'Nosferatu');
    const page = await pageOf(movie);
    const select = page.find('select', run.strings['pick.version']);
    expect(select.props.choices.length).toBe(2);
    expect(select.props.value).toBe(select.props.choices[0].value);
    const other = select.props.choices[1].value;
    await page.choose(select, other);
    expect(page.find('select', run.strings['pick.version']).props.value).toBe(other);
    await page.press('button', (b: any) => b.props.kind === 'primary');
    await run.until(() => run.opened.length, { timeout: 10_000 });
    expect(run.opened[0].key).toBe(movie.Id);
    expect(run.opened[0].variant).toBe(other);
    expect(run.opened[0].variants?.length).toBe(2);
    expect(run.errors).toEqual([]);
  });

  test('a film with two soundtracks and subtitles has pickers for them, and the chosen soundtrack is played', async () => {
    const movie = await one('Movie', 'Night of the Living');
    const page = await pageOf(movie);
    expect(page.query('select', run.strings['pick.version'])).toBeNull();
    const audio = page.find('select', run.strings['pick.audio']);
    expect(audio.props.choices.length).toBe(2);
    expect(audio.props.value).toBe(audio.props.choices[0].value);
    const subtitles = page.find('select', run.strings['pick.subtitles']);
    expect(subtitles.props.value).toBe('auto');
    expect(subtitles.props.choices.slice(0, 2).map((c: any) => c.label)).toEqual([run.strings['pick.auto'], run.strings['pick.off']]);
    // One inside the file and two files beside it.
    expect(subtitles.props.choices.length).toBe(5);

    await page.choose(audio, audio.props.choices[1].value);
    await page.press('button', (b: any) => b.props.kind === 'primary');
    await run.until(() => run.opened.length, { timeout: 10_000 });
    expect(run.opened[0].key).toBe(movie.Id);
    expect(run.opened[0].audio).toBe(2);
    // The subtitles were not touched: the film says nothing of switching them off.
    expect(run.opened[0].subtitle).not.toBe(false);
    expect(run.errors).toEqual([]);
  });

  test('subtitles switched off on the page are off in the film', async () => {
    const movie = await one('Movie', 'Night of the Living');
    const page = await pageOf(movie);
    await page.choose(page.find('select', run.strings['pick.subtitles']), 'off');
    await page.press('button', (b: any) => b.props.kind === 'primary');
    await run.until(() => run.opened.length, { timeout: 10_000 });
    expect(run.opened[0].subtitle).toBe(false);
    expect(run.opened[0].audio).toBeUndefined();
  });

  test('a film partly watched goes on from there, or from the beginning', async () => {
    const movie = await one('Movie', 'Sherlock Jr');
    try {
      await server(`/UserItems/${movie.Id}/UserData?userId=${userId}`, { method: 'POST', body: JSON.stringify({ PlaybackPositionTicks: 125 * 10_000_000, Played: false }) });
      const page = await pageOf(movie);
      expect(page.query('progress')).toBeNull();

      const resume = page.find('button', (b: any) => b.props.kind === 'primary');
      expect(resume.text).toBe(run.strings['play.resume'].replace('{time}', '2:05'));
      await page.press('button', run.strings['play.restart']);
      await run.until(() => run.opened.length, { timeout: 10_000 });
      expect(run.opened[0].startAt).toBe(0);
      expect(run.opened[0].resume).toBeUndefined();
      await page.press(page.find('button', (b: any) => b.props.kind === 'primary'));
      await run.until(() => run.opened.length === 2, { timeout: 10_000 });
      expect(Math.round(run.opened[1].resume!.position)).toBe(125);
    } finally {
      await unplayed(movie.Id);
    }
  });

  test('marking a film watched changes its mark and the server, and back', async () => {
    const movie = await one('Movie', 'Metropolis');
    await unplayed(movie.Id);
    try {
      const page = await pageOf(movie);
      expect(act(page, 'watched').on).toBe(false);
      await page.action('detail', 'watched');
      await run.until(() => act(page, 'watched').on === true && !act(page, 'watched').busy, { timeout: 10_000 });
      expect((await userData(movie.Id)).Played).toBe(true);

      await page.action('detail', 'watched');
      await run.until(() => act(page, 'watched').on === false && !act(page, 'watched').busy, { timeout: 10_000 });
      expect((await userData(movie.Id)).Played).toBe(false);
      expect(errors(page)).toEqual([]);
      expect(run.toasts).toEqual([]);
      expect(run.errors).toEqual([]);
    } finally {
      await unplayed(movie.Id);
    }
  });

  test('adding a film to the favourites changes its mark and the server, and back', async () => {
    const movie = await one('Movie', 'His Girl Friday');
    await unfavorite(movie.Id);
    try {
      const page = await pageOf(movie);
      await page.action('detail', 'favorite');
      await run.until(() => act(page, 'favorite').on === true && !act(page, 'favorite').busy, { timeout: 10_000 });
      expect((await userData(movie.Id)).IsFavorite).toBe(true);

      await page.action('detail', 'favorite');
      await run.until(() => act(page, 'favorite').on === false && !act(page, 'favorite').busy, { timeout: 10_000 });
      expect((await userData(movie.Id)).IsFavorite).toBe(false);
      expect(run.toasts).toEqual([]);
      expect(run.errors).toEqual([]);
    } finally {
      await unfavorite(movie.Id);
    }
  });

  test('a card\'s menu marks a film watched and back, and the card alone is read again in "More like this"', async () => {
    const movie = await one('Movie', 'Metropolis');
    const data = (id: string) => userData(id);
    await unplayed(movie.Id);
    try {
      const page = await run.mount({ kind: 'search', query: movie.Name });
      const card = () => page.find('card', (c: any) => c.props.id === movie.Id);
      await run.until(card, { timeout: 10_000 });
      await page.menu(card(), 'watched');
      await run.until(() => card().props.watched === true, { timeout: 10_000 });
      expect((await data(movie.Id)).Played).toBe(true);
      await page.menu(card(), 'unwatched');
      await run.until(() => !card().props.watched, { timeout: 10_000 });
      expect((await data(movie.Id)).Played).toBe(false);

      await page.press(card());
      const shelf = () => page.find('shelf', run.strings['title.similar']);
      const alike = (await run.until(shelf, { timeout: 10_000 })).kids.map((c) => c.props.id);
      // One not watched yet: the account's marks are as an earlier run left them.
      const other = shelf().kids.find((c) => !c.props.watched)!.props.id as string;
      const near = () => shelf().kids.find((c) => c.props.id === other)!;
      try {
        await page.menu(near(), 'watched');
        await run.until(() => near().props.watched === true, { timeout: 10_000 });
        expect(shelf().kids.map((c) => c.props.id)).toEqual(alike);
      } finally {
        await unplayed(other);
      }
      expect(run.errors).toEqual([]);
    } finally {
      await unplayed(movie.Id);
    }
  });

  test('a series has its seasons as tabs, each with its episodes, and an episode plays with the series as its queue', async () => {
    const show = await one('Series', 'Beverly Hillbillies');
    const page = await pageOf(show);
    expect(page.find('detail').props.title).toBe('The Beverly Hillbillies');
    const tabs = page.find('tabs');
    expect(tabs.props.choices.length).toBe(2);
    const first = tabs.props.value;
    expect(tabs.props.choices.map((c: any) => c.value)).toContain(first);

    const rows = () => page.find('list').kids.filter((k: any) => k.tag === 'fp-card');
    await run.until(() => rows().length === 4, { timeout: 10_000 });
    const before = rows().map((c: any) => c.props.id);
    expect(new Set(before).size).toBe(4);

    const other = tabs.props.choices.find((c: any) => c.value !== first).value;
    await page.choose(page.find('tabs'), other);
    await run.until(() => rows().length === 4 && !before.includes(rows()[0].props.id), { timeout: 10_000 });
    const after = rows().map((c: any) => c.props.id);
    expect(after.some((id: string) => before.includes(id))).toBe(false);
    // The season before is kept: back to it without waiting.
    await page.choose(page.find('tabs'), first);
    expect(rows().map((c: any) => c.props.id)).toEqual(before);

    // The button of what is next, and the marks of the series.
    const next = page.query('button', (b: any) => b.props.kind === 'primary');
    if (next) expect(next.text).toMatch(/S\d+ E\d+/);
    expect(act(page, 'watched')).toBeTruthy();

    await page.press(rows()[1]);
    await run.until(() => run.opened.length, { timeout: 10_000 });
    expect(run.opened[0].key).toBe(before[1]);
    expect(run.opened[0].episodes?.length).toBe(8);
    expect(errors(page)).toEqual([]);
    expect(run.errors).toEqual([]);
  });

  test('an episode has a page of its own with a way to its series, and back is the episode again', async () => {
    const show = await one('Series', 'Beverly Hillbillies');
    const seasons = (await server(`/Shows/${show.Id}/Seasons?userId=${userId}`)).Items as any[];
    const last = seasons.at(-1);
    const episodes = (await server(`/Shows/${show.Id}/Episodes?userId=${userId}&seasonId=${last.Id}`)).Items as any[];

    // The page of an episode: found by the search, which names an episode by its series.
    const page = await run.mount({ kind: 'search', query: episodes[0].Name });
    await page.press(await run.until(() => page.find('card', (c: any) => c.props.id === episodes[0].Id), { timeout: 10_000 }));
    // Named by its series, the episode under it.
    const named = (d: any) => typeof d.props.subtitle === 'string' && d.props.subtitle.endsWith(episodes[0].Name);
    await run.until(() => page.find('detail', named).props.facts, { timeout: 10_000 });
    expect(page.find('detail').props.title).toBe('The Beverly Hillbillies');
    await page.press('button', run.strings['title.series']);
    await run.until(() => page.find('tabs', run.strings['series.seasons']), { timeout: 10_000 });
    await run.until(() => page.find('list').kids.length === 4, { timeout: 10_000 });
    // Back is the episode again, drawn at once from what was kept.
    await page.fire('detail', 'back');
    expect(named(page.find('detail'))).toBe(true);
    expect(run.errors).toEqual([]);
  });

  test('the cast is a shelf of people, and one of them opens that person', async () => {
    const movie = await one('Movie', 'Charade');
    const page = await pageOf(movie);
    const shelf = page.find('shelf', run.strings['title.cast']);
    const people = shelf.kids.filter((k: any) => k.tag === 'fp-card');
    expect(people.length).toBeGreaterThan(5);
    expect(new Set(people.map((p: any) => p.props.id)).size).toBe(people.length);
    expect(people.every((p: any) => p.props.title && p.props.subtitle)).toBe(true);
    expect(people.some((p: any) => String(p.props.image ?? '').includes('/Images/Primary'))).toBe(true);
    const name = people[1].props.title;

    await page.press(people[1]);
    // Whatever a person's page draws, it is not the film any more and not an error.
    await run.until(() => !page.query('shelf', run.strings['title.cast']), { timeout: 10_000 });
    await run.until(() => !page.query('spinner'), { timeout: 10_000 }).catch(() => {});
    expect(errors(page)).toEqual([]);
    expect(run.errors).toEqual([]);
    expect(name.length).toBeGreaterThan(0);
  });

  test('titles like this one are a shelf, and one of them opens its own page', async () => {
    const movie = await one('Movie', 'Charade');
    const page = await pageOf(movie);
    const shelf = await run.until(() => page.find('shelf', run.strings['title.similar']), { timeout: 10_000 });
    const cards = shelf.kids.filter((k: any) => k.tag === 'fp-card');
    expect(cards.length).toBeGreaterThan(0);
    const { id, title } = cards[0].props;
    expect(id).not.toBe(movie.Id);
    await page.press(cards[0]);
    await run.until(() => page.find('detail').props.title === title, { timeout: 10_000 });
    // Back: the film again at once, with its shelf as it was.
    await page.fire('detail', 'back');
    expect(page.find('detail').props.title).toBe('Charade');
    expect(page.find('shelf', run.strings['title.similar']).kids[0].props.id).toBe(id);
    expect(run.errors).toEqual([]);
  });
});
