// The browsing pages against a real Jellyfin server: the tabs, a library's grid with its sort and filters, the way
// back, the search. Skipped unless a server is named:
//
//   dev/jellyfin-up.sh
//   JELLYFIN_URL=http://127.0.0.1:8096 JELLYFIN_USER=demo JELLYFIN_PASS=demo bun test tests/browse.live.test.ts
//
// It marks one film watched for a moment and puts it back as it was.

import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { startPlugin } from '@frameplayer/plugin/test';

const URL_ = process.env.JELLYFIN_URL?.replace(/\/+$/, '');
const live = URL_ ? describe : describe.skip;

const DEVICE = 'frameplayer-browse-test';
const AUTH = `MediaBrowser Client="Frame Player", Device="Frame Player", DeviceId="${DEVICE}", Version="test"`;

type Run = Awaited<ReturnType<typeof startPlugin>>;
type Surface = Awaited<ReturnType<Run['mount']>>;
type Node = ReturnType<Surface['find']>;

const cardsOf = (node: Node): Node[] => node.kids.filter((kid) => kid.tag === 'fp-card' || kid.tag === 'card');
const ids = (node: Node): string[] => cardsOf(node).map((card) => String(card.props.id));

live('browsing a real server', () => {
  let token = '';
  let userId = '';
  let serverId = '';

  const server = async (path: string, init: RequestInit = {}) => {
    const answer = await fetch(URL_ + path, { ...init, headers: { Authorization: `${AUTH}, Token="${token}"`, 'Content-Type': 'application/json', ...init.headers } });
    const text = await answer.text();
    if (!answer.ok) throw new Error(`${path}: ${answer.status} ${text.slice(0, 200)}`);
    return text ? JSON.parse(text) : null;
  };
  const movies = async (params = '') => (await server(`/Items?userId=${userId}&recursive=true&includeItemTypes=Movie&${params}`)).Items as any[];
  /** The plugin signed in, with a count of what it asked the server for. */
  const start = async (prefs: Record<string, unknown> = {}) => {
    const asked: string[] = [];
    const run = await startPlugin({
      fetch: (url, init) => {
        asked.push(String(url));
        return fetch(url, init);
      },
      origins: [new URL(URL_!).origin],
      storage: { account: { server: URL_, serverId, serverName: 'live', deviceId: DEVICE, userId, userName: 'live' }, deviceId: DEVICE, prefs },
      secrets: { token },
    });
    return { run, asked };
  };
  /** The Movies library opened from the Libraries tab, its first page read. */
  const openMovies = async (run: Run) => {
    const page = await run.mount();
    await page.choose('tabs', 'libraries');
    await run.until(() => page.find('card', 'Movies'));
    await page.press('card', 'Movies');
    await run.until(() => cardsOf(page.find('grid', 'Movies')).length > 0 && !page.find('grid', 'Movies').props.busy);
    return page;
  };

  beforeAll(async () => {
    serverId = (await (await fetch(`${URL_}/System/Info/Public`)).json()).Id;
    const signed = await server('/Users/AuthenticateByName', { method: 'POST', body: JSON.stringify({ Username: process.env.JELLYFIN_USER, Pw: process.env.JELLYFIN_PASS }) });
    token = signed.AccessToken;
    userId = signed.User.Id;
  });
  afterAll(async () => {
    if (token) await server('/Sessions/Logout', { method: 'POST' }).catch(() => {});
  });

  test('the home tab has a shelf of the newest of each library', async () => {
    const { run } = await start();
    try {
      const page = await run.mount();
      const shelf = await run.until(() => page.find('shelf', 'Latest in Movies'));
      expect(cardsOf(shelf).length).toBeGreaterThan(0);
      expect(cardsOf(shelf).every((card) => card.props.id && card.props.title)).toBe(true);
      expect(shelf.props.more).toBe(run.strings.all);
      expect(page.find('shelf', 'Latest in Shows')).toBeTruthy();
      expect(page.query('spinner')).toBeNull();
      expect(run.errors).toEqual([]);

      // "All" is the library with the newest first, whatever order was kept for it.
      await page.fire(shelf, 'more');
      const grid = await run.until(() => (cardsOf(page.find('grid', 'Movies')).length ? page.find('grid', 'Movies') : null));
      const newest = (await movies('sortBy=DateLastContentAdded,DateCreated,SortName&sortOrder=Descending,Descending,Ascending')).map((m) => m.Id);
      expect(ids(grid)).toEqual(newest);
      expect(page.find('select', run.strings['library.sort']).props.value).toBe('DateCreated');
      expect(run.storage.prefs?.views).toBeUndefined();
    } finally {
      await run.stop();
    }
  });

  test('the libraries tab shows the libraries, and one opens as a grid of its films', async () => {
    const { run } = await start();
    try {
      const page = await run.mount();
      await page.choose('tabs', 'libraries');
      await run.until(() => page.find('card', 'Movies'));
      expect(page.all('card').map((card) => card.props.title).sort()).toEqual(['Movies', 'Shows']);
      expect(page.find('card', 'Movies').props.image).toContain(new URL(URL_!).origin);
      expect(run.storage.prefs.tab).toBe('libraries');

      await page.press('card', 'Movies');
      const grid = await run.until(() => (cardsOf(page.find('grid', 'Movies')).length ? page.find('grid', 'Movies') : null));
      const byName = (await movies('sortBy=SortName&sortOrder=Ascending')).map((m) => m.Id);
      expect(byName.length).toBe(8);
      expect(ids(grid)).toEqual(byName);
      // All eight are read: there is no next page to ask for.
      expect(grid.props.page).toBeUndefined();
      expect(page.find('detail', 'Movies').props.back).toBe(run.strings.back);
      expect(run.errors).toEqual([]);
    } finally {
      await run.stop();
    }
  });

  test('another sort asks again and puts the cards in its order; the button turns it round', async () => {
    const { run, asked } = await start();
    try {
      const page = await openMovies(run);
      const before = ids(page.find('grid', 'Movies'));
      const lists = () => asked.filter((url) => new URL(url).pathname === '/Items').length;
      const was = lists();

      await page.choose(page.find('select', run.strings['library.sort']), 'PremiereDate');
      await run.until(() => lists() > was && cardsOf(page.find('grid', 'Movies')).length === 8 && !page.find('grid', 'Movies').props.busy);
      const newestFirst = (await movies('sortBy=PremiereDate,SortName&sortOrder=Descending,Ascending')).map((m) => m.Id);
      expect(ids(page.find('grid', 'Movies'))).toEqual(newestFirst);
      expect(ids(page.find('grid', 'Movies'))).not.toEqual(before);
      expect(run.storage.prefs.views[Object.keys(run.storage.prefs.views)[0]].sortBy).toBe('PremiereDate');

      await page.press('button', run.strings['library.descending']);
      await run.until(() => page.query('button', run.strings['library.ascending']) && cardsOf(page.find('grid', 'Movies')).length === 8);
      const oldestFirst = (await movies('sortBy=PremiereDate,SortName&sortOrder=Ascending,Ascending')).map((m) => m.Id);
      expect(ids(page.find('grid', 'Movies'))).toEqual(oldestFirst);
      expect(run.errors).toEqual([]);
    } finally {
      await run.stop();
    }
  });

  test('the Unwatched switch leaves out what was seen, and the genres of the library can be chosen', async () => {
    // One film is marked seen for the test, and put back as it was after it.
    const film = (await movies('sortBy=SortName&sortOrder=Descending&limit=1'))[0];
    const seenBefore = film.UserData?.Played === true;
    if (!seenBefore) await server(`/UserPlayedItems/${film.Id}?userId=${userId}`, { method: 'POST' });
    const { run } = await start();
    try {
      const page = await openMovies(run);
      expect(ids(page.find('grid', 'Movies'))).toContain(film.Id);

      await page.toggle(page.find('switch', run.strings['library.unwatched']), true);
      await run.until(() => !page.find('grid', 'Movies').props.busy && !ids(page.find('grid', 'Movies')).includes(film.Id));
      const left = ids(page.find('grid', 'Movies'));
      expect(left.length).toBeLessThan(8);
      expect(left).not.toContain(film.Id);

      // Switched off again, everything is back.
      await page.toggle(page.find('switch', run.strings['library.unwatched']), false);
      await run.until(() => cardsOf(page.find('grid', 'Movies')).length === 8);

      // The genres come from the server; one that no film has gives the message with the way out.
      const genres = await run.until(() => page.find('select', run.strings['library.genre']));
      expect(genres.props.choices[0]).toEqual({ value: '', label: run.strings['library.all_genres'] });
      expect(genres.props.choices.length).toBeGreaterThan(1);
      const genre = genres.props.choices[1].value;
      await page.choose(genres, genre);
      const wanted = (await movies(`sortBy=SortName&genres=${encodeURIComponent(genre)}`)).map((m) => m.Id);
      await run.until(() => !page.find('grid', 'Movies').props.busy && cardsOf(page.find('grid', 'Movies')).length === wanted.length);
      expect(ids(page.find('grid', 'Movies'))).toEqual(wanted);
      expect(run.errors).toEqual([]);
    } finally {
      await run.stop();
      if (!seenBefore) await server(`/UserPlayedItems/${film.Id}?userId=${userId}`, { method: 'DELETE' });
    }
  });

  test('back from a title shows the same cards at once, without asking again', async () => {
    const { run, asked } = await start();
    try {
      const page = await openMovies(run);
      const before = ids(page.find('grid', 'Movies'));
      await page.press(cardsOf(page.find('grid', 'Movies'))[2]);
      // The title's page: its own way back, once it has drawn one.
      const title = await run.until(() => page.all('detail').find((detail) => detail.props.title !== 'Movies' && detail.listens.has('back')));
      const was = asked.length;
      await page.fire(title, 'back');
      // At once: no waiting between the event and the cards.
      expect(page.query('spinner')).toBeNull();
      const grid = page.find('grid', 'Movies');
      expect(grid.props.busy).toBeFalsy();
      expect(ids(grid)).toEqual(before);
      expect(asked.slice(was).filter((url) => new URL(url).pathname === '/Items')).toEqual([]);
      expect(run.errors).toEqual([]);
    } finally {
      await run.stop();
    }
  });

  test('the search finds a film by a word of its name', async () => {
    const { run } = await start();
    try {
      const page = await run.mount({ kind: 'search', query: 'General' });
      const card = await run.until(() => page.find('card', 'The General'));
      expect(card.props.id).toBeTruthy();
      expect(card.parent?.tag).toMatch(/grid$/);
      expect(run.errors).toEqual([]);

      const none = await run.mount({ kind: 'search', query: 'zzzqqqxxx' });
      const message = await run.until(() => none.find('message'));
      expect(message.props.icon).toBe('search');
      expect(message.props.title).toBe(run.strings['search.empty_title']);
    } finally {
      await run.stop();
    }
  });

  test('the favourites tab says how a title gets there, or shows the ones there are', async () => {
    const { run } = await start({ tab: 'favorites' });
    try {
      const page = await run.mount();
      // Others use this server too: with a favourite of theirs there are shelves, not the message.
      const any = (await server(`/Items?userId=${userId}&recursive=true&includeItemTypes=Movie,Series,Episode&filters=IsFavorite&limit=1`)).Items.length > 0;
      if (any) {
        await run.until(() => page.find('shelf'));
      } else {
        const message = await run.until(() => page.find('message'));
        expect(message.props.title).toBe(run.strings['favorites.empty_title']);
        expect(message.props.text).toBe(run.strings['favorites.empty']);
      }
      expect(run.errors).toEqual([]);
    } finally {
      await run.stop();
    }
  });
});
