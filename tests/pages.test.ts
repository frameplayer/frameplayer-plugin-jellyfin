// Browsing the pretend server of `fake-jellyfin.ts`: the home shelves, the tabs, a library's grid with its paging,
// order and filters, the way back, the search, the favourites, a collection, a folder, a person.

import { describe, expect, test } from 'bun:test';
import { startPlugin } from '@frameplayer/plugin/test';
import { fakeJellyfin, ID, PEOPLE, SERVER_ID, SERVER_NAME, TICKS, USER, type Fake } from './fake-jellyfin';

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

/** A signed-in viewer; `prefs` is what the plugin kept of their choices. */
const viewer = (fake: Fake, prefs?: Record<string, unknown>): Options => ({ fetch: fake.fetch, ...fake.signedIn(prefs ? { prefs } : {}) });

const cardsIn = (node: Node) => node.kids.filter((k) => k.tag === 'fp-card');
const titles = (node: Node) => cardsIn(node).map((c) => c.props.title);
/** The requests for a list of items: a library's page, a search, the favourites. */
const lists = (fake: Fake) => fake.sent('GET', '/Items');

/** A library's page, from its card on the home page's first shelf: answers once its first cards are drawn. */
async function library(run: Run, name: string, cards = 1): Promise<Surface> {
  const page = await run.mount();
  if (page.find('tabs').props.value !== 'home') await page.choose('tabs', 'home');
  await page.press(await run.until(() => cardsIn(page.find('shelf', run.strings['tab.libraries'])).find((c) => c.props.title === name)));
  await run.until(() => cardsIn(page.find('grid', name)).length >= cards);
  return page;
}

describe('the first page', () => {
  test('home has what is under way, what is next and the newest of each library with video', async () => {
    const fake = fakeJellyfin();
    await watch(viewer(fake), async (run) => {
      const s = run.strings;
      const page = await run.mount();
      await run.until(() => page.find('shelf'));
      const latest = (name: string) => s['home.latest'].replace('{name}', name);
      // What is under way first, then the way into the libraries, then what is new in each.
      const shelves = [s['home.continue'], s['home.next_up'], s['tab.libraries'], latest('Movies'), latest('Shows'), latest('Clips')];
      expect(page.all('shelf').map((shelf) => shelf.props.title)).toEqual(shelves);
      expect(page.title).toBe(SERVER_NAME);
      expect(page.find('tabs').props.value).toBe('home');

      const [under_way] = cardsIn(page.find('shelf', s['home.continue']));
      expect(under_way.props).toMatchObject({ id: ID.friday, title: 'His Girl Friday', subtitle: '1940' });
      expect(under_way.props.progress).toBeCloseTo(600 / 5520, 5);
      // The pictures of the page the card opens, for the player to fetch ahead: the poster and the large backdrop,
      // neither of them the card's own picture.
      expect(under_way.props.prefetch).toHaveLength(2);
      expect(under_way.props.prefetch[0]).toContain(`/Items/${ID.friday}/Images/Primary`);
      expect(under_way.props.prefetch[1]).toContain(`/Items/${ID.friday}/Images/Backdrop`);
      expect(under_way.props.prefetch).not.toContain(under_way.props.image);
      const [next] = cardsIn(page.find('shelf', s['home.next_up']));
      expect(next.props).toMatchObject({ id: ID.s1e2, title: 'The Beverly Hillbillies', subtitle: 'S1 E2 · Getting Settled' });
      // The newest first, without what was watched.
      expect(titles(page.find('shelf', latest('Movies')))).toEqual(['His Girl Friday', 'The General', 'Charade']);
      const [series] = cardsIn(page.find('shelf', latest('Shows')));
      expect(series.props).toMatchObject({ id: ID.series, title: 'The Beverly Hillbillies', subtitle: '1962 – 1971' });
      expect(series.props).toMatchObject({ badge: '4', corner: '6.9', cornertone: 'warn' });
      expect(titles(page.find('shelf', latest('Clips')))).toEqual(['Beach', 'Garden']);

      // "Next up" without the episode that "Continue watching" has; no row for collections, none for music.
      expect(fake.sent('GET', '/Shows/NextUp')[0].query).toMatchObject({ userId: USER.id, enableResumable: 'false' });
      expect(fake.sent('GET', '/Items/Latest').map((r) => r.query.parentId)).toEqual([ID.movies, ID.shows, ID.clips]);
      expect(fake.requests.every((r) => r.token === 'token-1')).toBe(true);
    });
  });

  test('a film under way plays from the button on its card, from where it was left, and the card opens its page', async () => {
    const fake = fakeJellyfin();
    await watch(viewer(fake), async (run) => {
      const page = await run.mount();
      const card = await run.until(() => page.find('card', 'His Girl Friday'));
      expect(card.listens.has('play')).toBe(true);
      // The newest of a library only opens: no play button on its cards.
      const latest = page.find('shelf', run.strings['home.latest'].replace('{name}', 'Movies'));
      expect(cardsIn(latest).some((c) => c.listens.has('play'))).toBe(false);

      await page.fire(card, 'play');
      const film = await run.until(() => run.opened[0]);
      expect(film.key).toBe(ID.friday);
      expect(film.resume?.position).toBe(600);

      await page.press(page.find('card', 'His Girl Friday'));
      await run.until(() => page.find('detail', 'His Girl Friday').props.facts);
      expect(run.opened.length).toBe(1);
    });
  });

  test('"All" over a library\'s newest opens the library with the newest first, whatever order was kept for it', async () => {
    const fake = fakeJellyfin();
    const kept = { sortBy: 'CommunityRating', descending: true, unplayed: true, favorite: false, genre: '' };
    await watch(viewer(fake, { views: { [ID.movies]: kept } }), async (run) => {
      const page = await run.mount();
      const shelf = await run.until(() => page.find('shelf', run.strings['home.latest'].replace('{name}', 'Movies')));
      expect(shelf.props.more).toBe(run.strings.all);
      await page.fire(shelf, 'more');
      const grid = await run.until(() => cardsIn(page.find('grid', 'Movies')).length && page.find('grid', 'Movies'));
      expect(titles(grid)).toEqual(['The Gold Rush', 'His Girl Friday', 'The General', 'Charade']);
      expect(lists(fake).at(-1)!.query).toMatchObject({
        parentId: ID.movies, includeItemTypes: 'Movie',
        sortBy: 'DateLastContentAdded,DateCreated,SortName', sortOrder: 'Descending,Descending,Ascending',
      });
      expect(lists(fake).at(-1)!.query.filters).toBeUndefined();
      expect(page.find('select', run.strings['library.sort']).props.value).toBe('DateCreated');
    });
  });

  test('the tab chosen is kept, and is the one the section opens on next time', async () => {
    const fake = fakeJellyfin();
    let kept: Record<string, unknown> = {};
    await watch(viewer(fake), async (run) => {
      const s = run.strings;
      const page = await run.mount();
      // The libraries are the home page's first shelf: no tab of their own. Music is another player's.
      expect(page.find('tabs').props.choices).toEqual([
        { value: 'home', label: s['tab.home'] },
        { value: 'favorites', label: s['tab.favorites'] },
      ]);
      expect(titles(await run.until(() => page.find('shelf', s['tab.libraries'])))).toEqual(['Movies', 'Shows', 'Collections', 'Clips']);
      await page.choose('tabs', 'favorites');
      await run.until(() => page.find('message', s['favorites.empty_title']));
      await run.until(() => run.storage.prefs?.tab === 'favorites');
      kept = run.storage.prefs as Record<string, unknown>;
    });
    await watch(viewer(fake, kept), async (run) => {
      const page = await run.mount();
      expect(page.find('tabs').props.value).toBe('favorites');
      await run.until(() => page.find('message', run.strings['favorites.empty_title']));
      expect(page.query('shelf')).toBeNull();
    });
    // A tab of before, the libraries', opens on the home page.
    await watch(viewer(fake, { tab: 'libraries' }), async (run) => {
      const page = await run.mount();
      expect(page.find('tabs').props.value).toBe('home');
    });
  });

  test('a tab kept by a version that had another one opens on home', async () => {
    const fake = fakeJellyfin();
    await watch(viewer(fake, { tab: 'downloads' }), async (run) => {
      const page = await run.mount();
      expect(page.find('tabs').props.value).toBe('home');
      await run.until(() => page.find('shelf'));
    });
  });

  for (const how of ['network', 500] as const) {
    const failing = how === 'network' ? 'is not reached' : 'answers with an error';
    test(`a server that ${failing} is said so on the home page, and "Try again" asks again`, async () => {
      const fake = fakeJellyfin();
      fake.fail(how);
      await watch(viewer(fake), async (run) => {
        const s = run.strings;
        const page = await run.mount();
        const message = await run.until(() => page.find('message', { kind: 'error' }));
        expect(message.props).toMatchObject({ title: s['error.unreachable_title'], text: s['error.unreachable'] });
        expect(run.secrets.token).toBe('token-1');
        fake.mend();
        await page.press('button', s.again);
        await run.until(() => page.find('shelf', s['home.continue']));
        expect(page.query('message')).toBeNull();
      });
    });
  }

  test('an older server, with its lists under the user\'s own path, shows the same home page', async () => {
    // Before 10.9 the newer addresses were not there: the server's version says which way is its own.
    const fake = fakeJellyfin({ version: '10.8.13' });
    fake.fail(404, /^\/(UserViews|UserItems\/Resume)$/);
    await watch(viewer(fake), async (run) => {
      const s = run.strings;
      const page = await run.mount();
      await run.until(() => page.find('shelf', s['home.continue']));
      expect(page.all('shelf').length).toBe(6);
      expect(fake.sent('GET', `/Users/${USER.id}/Views`).length).toBe(1);
      expect(fake.sent('GET', `/Users/${USER.id}/Items/Resume`).length).toBe(1);

      // The newer one is never tried.
      expect(fake.sent('GET', '/UserViews').length).toBe(0);
    });
  });

  test('a film better than Full HD says so over its picture\'s corner, not as a word before its year', async () => {
    const fake = fakeJellyfin();
    fake.setPicture(ID.charade, 3840, 2160);
    await watch(viewer(fake), async (run) => {
      const page = await run.mount();
      const latest = run.strings['home.latest'].replace('{name}', 'Movies');
      const charade = await run.until(() => cardsIn(page.find('shelf', latest)).find((c) => c.props.title === 'Charade'));
      expect(charade.props.badge).toBe('4K');
      expect(charade.props.marks).toBeUndefined();
      // One in Full HD has nothing there.
      expect(cardsIn(page.find('shelf', latest)).find((c) => c.props.title === 'The General')!.props.badge).toBeUndefined();
    });
  });

  test('the home asks ahead what its cards open, and is asked again quietly when the viewer comes back', async () => {
    const fake = fakeJellyfin();
    await watch(viewer(fake), async (run) => {
      const s = run.strings;
      const page = await run.mount();
      const friday = `/Items/${ID.friday}`;
      await run.until(() => fake.sent('GET', friday).length === 1);
      await page.press(cardsIn(page.find('shelf', s['home.continue']))[0]);
      // Drawn whole from what was asked ahead, not from the card while the server is asked; then asked again, quietly,
      // for what another device may have changed.
      await run.until(() => page.find('detail', 'His Girl Friday').props.facts);
      await run.until(() => fake.sent('GET', friday).length === 2);

      const resumes = fake.sent('GET', '/UserItems/Resume').length;
      await page.fire('detail', 'back');
      await run.until(() => page.find('shelf', s['home.continue']));
      // What the server has now comes in under what was kept: no spinner, no empty page in between.
      await run.until(() => fake.sent('GET', '/UserItems/Resume').length === resumes + 1);
      expect(page.query('spinner')).toBeNull();
    });
  });

  test('the libraries are drawn while the shelves are still asked for, and asked once between them', async () => {
    const fake = fakeJellyfin();
    fake.slow(/\/Resume$/, 1500);
    await watch(viewer(fake), async (run) => {
      const s = run.strings;
      const page = await run.mount();
      await run.until(() => page.find('shelf', s['tab.libraries']));
      expect(page.query('shelf', s['home.continue'])).toBeNull();
      await run.until(() => page.find('shelf', s['home.continue']));
      expect(fake.sent('GET', '/UserViews').length).toBe(1);
    });
  });

  test('a title asked ahead shows what another device changed since, once its page is open', async () => {
    const fake = fakeJellyfin();
    await watch(viewer(fake), async (run) => {
      const s = run.strings;
      const page = await run.mount();
      await run.until(() => fake.sent('GET', `/Items/${ID.friday}`).length === 1);
      // Watched further on another device: this plugin's revision does not know.
      fake.setMark(ID.friday, { PlaybackPositionTicks: 1200 * TICKS });
      await page.press(cardsIn(page.find('shelf', s['home.continue']))[0]);
      await run.until(() => page.find('button', s['play.resume'].replace('{time}', '20:00')));
    });
  });

  test('a server whose version was not kept is taken for a new one', async () => {
    const fake = fakeJellyfin();
    const options = viewer(fake);
    delete ((options.storage as Record<string, Record<string, unknown>>).account).version;
    await watch(options, async (run) => {
      const page = await run.mount();
      await run.until(() => page.find('shelf', run.strings['home.continue']));
      expect(fake.sent('GET', '/UserItems/Resume').length).toBe(1);
      expect(fake.sent('GET', `/Users/${USER.id}/Items/Resume`).length).toBe(0);
    });
  });

  test('a server with nothing begun and nothing new says so under its libraries instead of empty shelves', async () => {
    const fake = fakeJellyfin();
    fake.setMark(ID.friday, { PlaybackPositionTicks: 0 });
    for (const library of [ID.movies, ID.shows, ID.clips]) fake.setPlayed(library, true);
    await watch(viewer(fake), async (run) => {
      const page = await run.mount();
      await run.until(() => page.find('message', run.strings['home.empty_title']));
      expect(page.all('shelf').map((shelf) => shelf.props.title)).toEqual([run.strings['tab.libraries']]);
    });
  });
});

describe('a library', () => {
  test('a long library is read sixty films at a time as the viewer scrolls, each film once', async () => {
    const fake = fakeJellyfin({ films: 70 });
    await watch(viewer(fake, { tab: 'libraries' }), async (run) => {
      const page = await library(run, 'Movies', 60);
      const grid = () => page.find('grid', 'Movies');
      expect(cardsIn(grid()).length).toBe(60);
      const first = grid().props.page;
      expect(typeof first).toBe('string');

      await page.fire(grid(), 'end');
      await run.until(() => cardsIn(grid()).length === 74);
      const ids = cardsIn(grid()).map((c) => c.props.id);
      expect(new Set(ids).size).toBe(74);
      // Nothing more to read: the grid is told so by having no page.
      expect('page' in grid().props).toBe(false);
      expect(lists(fake).map((r) => [r.query.startIndex, r.query.limit])).toEqual([['0', '60'], ['60', '60']]);

      await page.fire(grid(), 'end');
      await run.settle();
      expect(lists(fake).length).toBe(2);
      expect(cardsIn(grid()).length).toBe(74);
    });
  });

  test('the page of a long library changes with every part read', async () => {
    const fake = fakeJellyfin({ films: 130 });
    await watch(viewer(fake, { tab: 'libraries' }), async (run) => {
      const page = await library(run, 'Movies', 60);
      const grid = () => page.find('grid', 'Movies');
      const first = grid().props.page;
      await page.fire(grid(), 'end');
      await run.until(() => cardsIn(grid()).length === 120);
      expect(typeof grid().props.page).toBe('string');
      expect(grid().props.page).not.toBe(first);
      await page.fire(grid(), 'end');
      await run.until(() => cardsIn(grid()).length === 134);
      expect('page' in grid().props).toBe(false);
    });
  });

  test('the order and the filters are sent to the server, and kept for the library', async () => {
    const fake = fakeJellyfin();
    await watch(viewer(fake, { tab: 'libraries' }), async (run) => {
      const s = run.strings;
      const page = await library(run, 'Movies', 4);
      const grid = () => page.find('grid', 'Movies');
      const last = () => lists(fake).at(-1)!.query;
      expect(titles(grid())).toEqual(['Charade', 'His Girl Friday', 'The General', 'The Gold Rush']);
      expect(last()).toMatchObject({ userId: USER.id, parentId: ID.movies, includeItemTypes: 'Movie', recursive: 'true', startIndex: '0' });
      expect(last()).toMatchObject({ sortBy: 'SortName', sortOrder: 'Ascending' });
      expect(last().filters).toBeUndefined();
      expect(last().genres).toBeUndefined();

      // The best first; the name only breaks ties, and runs forward.
      await page.choose(page.find('select', s['library.sort']), 'CommunityRating');
      await run.until(() => titles(grid())[0] === 'The General');
      expect(titles(grid())).toEqual(['The General', 'The Gold Rush', 'Charade', 'His Girl Friday']);
      expect(last()).toMatchObject({ sortBy: 'CommunityRating,SortName', sortOrder: 'Descending,Ascending' });

      // The order is a drawing alone; which way it runs is its label, under the pointer and for a screen reader.
      const order = page.find('button', s['library.descending']);
      expect(order.text).toBe('');
      const descending = order.props.glyph;
      expect(descending).toBeTruthy();
      await page.press('button', s['library.descending']);
      await run.until(() => titles(grid())[0] === 'His Girl Friday');
      expect(last()).toMatchObject({ sortBy: 'CommunityRating,SortName', sortOrder: 'Ascending,Ascending' });
      const ascending = page.find('button', s['library.ascending']);
      expect(ascending.text).toBe('');
      expect(ascending.props.glyph).toBeTruthy();
      expect(ascending.props.glyph).not.toBe(descending);

      await page.toggle(page.find('switch', s['library.unwatched']), true);
      await run.until(() => titles(grid()).length === 3);
      expect(titles(grid())).not.toContain('The Gold Rush');
      expect(last().filters).toBe('IsUnplayed');

      // The genres there are in this library, asked of the server.
      const genre = page.find('select', s['library.genre']);
      expect(genre.props.choices.map((c: { value: string }) => c.value)).toEqual(['', 'Action', 'Adventure', 'Comedy', 'Mystery', 'Romance']);
      expect(fake.sent('GET', '/Genres')[0].query.parentId).toBe(ID.movies);
      await page.choose(genre, 'Mystery');
      await run.until(() => titles(grid()).length === 1);
      expect(titles(grid())).toEqual(['Charade']);
      expect(last()).toMatchObject({ filters: 'IsUnplayed', genres: 'Mystery' });

      await run.until(() => run.storage.prefs?.views?.[ID.movies]?.genre === 'Mystery');
      const view = { sortBy: 'CommunityRating', descending: false, unplayed: true, favorite: false, genre: 'Mystery' };
      expect(run.storage.prefs.views).toEqual({ [ID.movies]: view });
    });
  });

  test('a library sorts by length, the shortest first, and turned round the longest', async () => {
    const fake = fakeJellyfin();
    await watch(viewer(fake, { tab: 'libraries' }), async (run) => {
      const s = run.strings;
      const page = await library(run, 'Movies', 4);
      const grid = () => page.find('grid', 'Movies');
      const last = () => lists(fake).at(-1)!.query;
      await page.choose(page.find('select', s['library.sort']), 'Runtime');
      await run.until(() => last().sortBy === 'Runtime,SortName');
      // The name only breaks ties.
      expect(last()).toMatchObject({ sortBy: 'Runtime,SortName', sortOrder: 'Ascending,Ascending' });
      await run.until(() => titles(grid())[0] === 'Charade');
      expect(titles(grid())).toEqual(['Charade', 'The General', 'His Girl Friday', 'The Gold Rush']);
      await page.press('button', s['library.ascending']);
      await run.until(() => titles(grid())[0] === 'The Gold Rush');
      expect(last()).toMatchObject({ sortBy: 'Runtime,SortName', sortOrder: 'Descending,Ascending' });
      expect(page.find('button', s['library.descending'])).toBeTruthy();
    });
  });

  test('a library kept by length opens by length; series and collections have no such order', async () => {
    const fake = fakeJellyfin();
    const view = { sortBy: 'Runtime', descending: true, unplayed: false, favorite: false, genre: '' };
    const views = { [ID.movies]: view, [ID.shows]: view, [ID.collections]: view };
    await watch(viewer(fake, { tab: 'libraries', views }), async (run) => {
      const sort = () => page.find('select', run.strings['library.sort']).props;
      const offered = () => (sort().choices as { value: string }[]).map((c) => c.value);
      const page = await library(run, 'Movies', 4);
      expect(lists(fake)[0].query).toMatchObject({ sortBy: 'Runtime,SortName', sortOrder: 'Descending,Ascending' });
      expect(sort().value).toBe('Runtime');
      expect(offered()).toContain('Runtime');

      for (const name of ['Shows', 'Collections']) {
        await page.fire('detail', 'back');
        await page.press(await run.until(() => page.find('card', name)));
        await run.until(() => cardsIn(page.find('grid', name)).length >= 1);
        expect(lists(fake).at(-1)!.query).toMatchObject({ sortBy: 'SortName', sortOrder: 'Ascending' });
        expect(sort().value).toBe('SortName');
        expect(offered()).not.toContain('Runtime');
      }
    });
  });

  test('filters nothing passes say so, and "Clear filters" brings the library back', async () => {
    const fake = fakeJellyfin();
    await watch(viewer(fake, { tab: 'libraries' }), async (run) => {
      const s = run.strings;
      const page = await library(run, 'Movies', 4);
      await page.toggle(page.find('switch', s['library.favorites']), true);
      const message = await run.until(() => page.find('message', s['library.no_match_title']));
      expect(message.props.text).toBe(s['library.no_match']);
      expect(lists(fake).at(-1)!.query.filters).toBe('IsFavorite');

      await page.press('button', s['library.clear']);
      await run.until(() => cardsIn(page.find('grid', 'Movies')).length === 4);
      expect(lists(fake).at(-1)!.query.filters).toBeUndefined();
      expect(page.find('switch', s['library.favorites']).props.checked).not.toBe(true);
    });
  });

  test('a library opens the way it was last shown, and another library has its own way', async () => {
    const fake = fakeJellyfin();
    const view = { sortBy: 'PremiereDate', descending: true, unplayed: true, favorite: false, genre: 'Comedy' };
    await watch(viewer(fake, { tab: 'libraries', views: { [ID.movies]: view } }), async (run) => {
      const s = run.strings;
      const page = await library(run, 'Movies', 3);
      expect(lists(fake)[0].query).toMatchObject({ parentId: ID.movies, sortBy: 'PremiereDate,SortName', sortOrder: 'Descending,Ascending' });
      expect(lists(fake)[0].query).toMatchObject({ filters: 'IsUnplayed', genres: 'Comedy' });
      expect(titles(page.find('grid', 'Movies'))).toEqual(['Charade', 'His Girl Friday', 'The General']);
      expect(page.find('select', s['library.sort']).props.value).toBe('PremiereDate');
      expect(page.find('select', s['library.genre']).props.value).toBe('Comedy');
      expect(page.find('switch', s['library.unwatched']).props.checked).toBe(true);

      await page.fire('detail', 'back');
      await page.press(await run.until(() => page.find('card', 'Shows')));
      await run.until(() => cardsIn(page.find('grid', 'Shows')).length === 1);
      const shows = lists(fake).at(-1)!.query;
      expect(shows).toMatchObject({ parentId: ID.shows, includeItemTypes: 'Series', sortBy: 'SortName', sortOrder: 'Ascending' });
      expect(shows.filters).toBeUndefined();
      expect(shows.genres).toBeUndefined();
    });
  });

  test('coming back from a title, the cards are there at once and the server is not asked for them again', async () => {
    const fake = fakeJellyfin({ films: 70 });
    await watch(viewer(fake, { tab: 'libraries' }), async (run) => {
      const page = await library(run, 'Movies', 60);
      await page.fire(page.find('grid', 'Movies'), 'end');
      await run.until(() => cardsIn(page.find('grid', 'Movies')).length === 74);
      await page.press('card', 'Reel 70');
      await run.until(() => page.find('detail', 'Reel 70') && page.find('button', run.strings['play.play']));
      const asked = lists(fake).length;

      await page.fire('detail', 'back');
      const grid = page.find('grid', 'Movies');
      expect(cardsIn(grid).length).toBe(74);
      expect('page' in grid.props).toBe(false);
      await run.settle();
      expect(lists(fake).length).toBe(asked);

      // And from the library to the home page it was opened from: drawn at once from what was kept, then asked
      // again once, quietly, for what changed on the server meanwhile.
      const libraries = fake.sent('GET', '/UserViews').length;
      await page.fire('detail', 'back');
      expect(titles(page.find('shelf', run.strings['tab.libraries']))).toContain('Movies');
      await run.settle();
      expect(fake.sent('GET', '/UserViews').length).toBe(libraries + 1);
    });
  });

  test('a library that cannot be read says so, and "Try again" reads it', async () => {
    const fake = fakeJellyfin();
    await watch(viewer(fake, { tab: 'libraries' }), async (run) => {
      const page = await run.mount();
      const card = await run.until(() => page.find('card', 'Movies'));
      fake.fail(503, /^\/Items$/);
      await page.press(card);
      await run.until(() => page.find('message', { kind: 'error' }));
      fake.mend();
      await page.press('button', run.strings.again);
      await run.until(() => cardsIn(page.find('grid', 'Movies')).length === 4);
    });
  });

  test('a library of collections lists them, and a collection\'s page has its films in the order they came out', async () => {
    const fake = fakeJellyfin();
    await watch(viewer(fake, { tab: 'libraries' }), async (run) => {
      const s = run.strings;
      const page = await library(run, 'Collections');
      expect(lists(fake).at(-1)!.query).toMatchObject({ parentId: ID.collections, includeItemTypes: 'BoxSet' });
      // Collections have an order and nothing to filter by.
      expect(page.query('switch')).toBeNull();
      expect(page.query('select', s['library.genre'])).toBeNull();
      const [card] = cardsIn(page.find('grid', 'Collections'));
      expect(card.props).toMatchObject({ id: ID.classics, title: 'Silent Classics', badge: '1' });

      await page.press(card);
      const detail = await run.until(() => page.find('detail', 'Silent Classics'));
      expect(detail.props.text).toBe('Before sound.');
      const grid = await run.until(() => cardsIn(page.find('grid', s['collection.titles'])).length && page.find('grid', s['collection.titles']));
      expect(titles(grid)).toEqual(['The Gold Rush', 'The General']);
      expect(cardsIn(grid).map((c) => c.props.watched)).toEqual([true, undefined]);
      expect(lists(fake).at(-1)!.query).toMatchObject({ parentId: ID.classics, recursive: 'false', sortBy: 'PremiereDate,SortName' });
      expect(lists(fake).at(-1)!.query.includeItemTypes).toBeUndefined();

      await page.press(cardsIn(grid)[1]);
      await run.until(() => page.find('detail', 'The General'));
    });
  });

  test('a plain folder library shows what it holds, and a folder in it opens as a page of its own', async () => {
    const fake = fakeJellyfin();
    await watch(viewer(fake, { tab: 'libraries' }), async (run) => {
      const page = await library(run, 'Clips', 2);
      const top = lists(fake).at(-1)!.query;
      expect(top).toMatchObject({ parentId: ID.clips, recursive: 'false' });
      expect(top.includeItemTypes).toBeUndefined();
      expect(page.query('switch')).toBeNull();
      expect(titles(page.find('grid', 'Clips'))).toEqual(['Garden', 'Holidays']);

      await page.press('card', 'Holidays');
      await run.until(() => page.find('detail', 'Holidays') && cardsIn(page.find('grid', 'Holidays')).length);
      expect(titles(page.find('grid', 'Holidays'))).toEqual(['Beach']);
      expect(lists(fake).at(-1)!.query).toMatchObject({ parentId: ID.holidays, recursive: 'false' });
      expect(page.title).toBe(run.strings['section.library']);

      await page.press('card', 'Beach');
      await run.until(() => page.find('detail', 'Beach') && page.find('button', run.strings['play.play']));
      // Back through the folder to the library, each as it was.
      await page.fire('detail', 'back');
      expect(titles(page.find('grid', 'Holidays'))).toEqual(['Beach']);
      await page.fire('detail', 'back');
      expect(titles(page.find('grid', 'Clips'))).toEqual(['Garden', 'Holidays']);
    });
  });
});

describe('the search, the favourites, a person', () => {
  test('the search finds titles, and the people who have a portrait', async () => {
    const fake = fakeJellyfin();
    await watch(viewer(fake), async (run) => {
      const s = run.strings;
      const page = await run.mount({ kind: 'search', query: 'char' });
      await run.until(() => page.find('grid', s['search.titles']));
      expect(page.title).toBe(s['search.title'].replace('{query}', 'char'));
      expect(titles(page.find('grid', s['search.titles']))).toEqual(['Charade']);
      const people = cardsIn(page.find('shelf', s['search.people']));
      expect(people.map((c) => [c.props.id, c.props.title])).toEqual([[ID.chaplin, 'Charlie Chaplin']]);
      expect(people[0].props.image).toContain(`/Items/${ID.chaplin}/Images/Primary`);
      expect(lists(fake)[0].query).toMatchObject({ searchTerm: 'char', includeItemTypes: 'Movie,Series,Episode,BoxSet', recursive: 'true' });
      expect(fake.sent('GET', '/Persons')[0].query.searchTerm).toBe('char');

      await page.press(people[0]);
      await run.until(() => page.find('detail', 'Charlie Chaplin') && page.find('card'));
      expect(titles(page.find('grid', s['person.movies']))).toEqual(['The Gold Rush']);
      expect(lists(fake).at(-1)!.query).toMatchObject({ personIds: ID.chaplin, includeItemTypes: 'Movie,Series' });

      // Back at what was found, without searching again.
      await page.fire('detail', 'back');
      expect(titles(page.find('grid', s['search.titles']))).toEqual(['Charade']);
      await run.settle();
      expect(lists(fake).filter((r) => r.query.searchTerm).length).toBe(1);
    });
  });

  test('words nothing on the server matches say so', async () => {
    const fake = fakeJellyfin();
    await watch(viewer(fake), async (run) => {
      const page = await run.mount({ kind: 'search', query: 'zeppelin' });
      const message = await run.until(() => page.find('message', run.strings['search.empty_title']));
      expect(message.props.text).toBe(run.strings['search.empty'].replace('{query}', 'zeppelin'));
    });
  });

  test('a search the server did not answer says so, and is asked again', async () => {
    const fake = fakeJellyfin();
    fake.fail('network');
    await watch(viewer(fake), async (run) => {
      const page = await run.mount({ kind: 'search', query: 'char' });
      await run.until(() => page.find('message', { kind: 'error' }));
      fake.mend();
      await page.press('button', run.strings.again);
      await run.until(() => page.find('card', 'Charade'));
    });
  });

  test('the favourites are films, series and episodes, each on a shelf of its own', async () => {
    const fake = fakeJellyfin();
    for (const id of [ID.charade, ID.series, ID.s2e1]) fake.setMark(id, { IsFavorite: true });
    await watch(viewer(fake, { tab: 'favorites' }), async (run) => {
      const s = run.strings;
      const page = await run.mount();
      await run.until(() => page.find('shelf'));
      expect(page.all('shelf').map((shelf) => [shelf.props.title, ...titles(shelf)])).toEqual([
        [s['favorites.movies'], 'Charade'],
        [s['favorites.series'], 'The Beverly Hillbillies'],
        [s['favorites.episodes'], 'The Beverly Hillbillies'],
      ]);
      expect(cardsIn(page.find('shelf', s['favorites.episodes']))[0].props.subtitle).toBe('S2 E1 · Jed Gets the Misery');
      expect(lists(fake).map((r) => r.query.includeItemTypes).sort()).toEqual(['Episode', 'Movie', 'Series']);
      expect(lists(fake).every((r) => r.query.filters === 'IsFavorite')).toBe(true);

      // An episode's page has the way to its series.
      await page.press(cardsIn(page.find('shelf', s['favorites.episodes']))[0]);
      // Named by its series, the episode under it.
      const detail = await run.until(() => page.find('detail', (d) => d.props.subtitle === 'S2 E1 · Jed Gets the Misery'));
      expect(detail.props.title).toBe('The Beverly Hillbillies');
      await page.press('button', s['title.series']);
      await run.until(() => page.find('detail', (d) => d.props.title === 'The Beverly Hillbillies' && !d.props.subtitle) && page.find('tabs', s['series.seasons']));
    });
  });

  test('a person of a title\'s cast stands once, and their page lists what they are in', async () => {
    const fake = fakeJellyfin();
    await watch(viewer(fake), async (run) => {
      const s = run.strings;
      const page = await run.mount({ kind: 'search', query: 'general' });
      await page.press(await run.until(() => page.find('card', 'The General')));
      const cast = await run.until(() => page.find('shelf', s['title.cast']));
      // Listed by the server as its director and as an actor in it.
      const people = cardsIn(cast).map((c) => [c.props.id, c.props.title, c.props.subtitle]);
      expect(people).toEqual([[ID.keaton, 'Buster Keaton', s['title.director']]]);

      await page.press(cardsIn(cast)[0]);
      await run.until(() => page.find('detail', 'Buster Keaton') && page.find('card'));
      expect(page.title).toBe(s['section.library']);
      // Who they are, as the server's web client shows: born, where, died, and a few words, with their portrait.
      const day = (iso: string) => new Date(iso).toLocaleDateString('en', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' });
      const who = PEOPLE[ID.keaton];
      const person = page.find('detail', 'Buster Keaton');
      expect(person.props.text).toBe(who.Overview);
      expect(day(who.PremiereDate)).toBe('October 4, 1895');
      expect(person.props.facts).toEqual([s['person.born'].replace('{date}', day(who.PremiereDate)), 'Piqua, Kansas, USA', s['person.died'].replace('{date}', day(who.EndDate!))]);
      expect(person.props.image).toContain('portrait-keaton');
      // What they are in, under the heading of its kind, as the server's web client lists it.
      expect(page.find('heading', s['person.movies'])).toBeTruthy();
      expect(titles(page.find('grid', s['person.movies']))).toEqual(['The General']);
      expect(lists(fake).at(-1)!.query).toMatchObject({ personIds: ID.keaton, limit: '100' });
      await page.fire('detail', 'back');
      await run.until(() => page.find('detail', 'The General'));
    });
  });

  test('a person\'s page the server did not answer says so, and is asked again', async () => {
    const fake = fakeJellyfin();
    await watch(viewer(fake), async (run) => {
      const page = await run.mount({ kind: 'search', query: 'char' });
      const person = await run.until(() => page.find('card', 'Charlie Chaplin'));
      fake.fail('network');
      await page.press(person);
      await run.until(() => page.find('detail', 'Charlie Chaplin') && page.find('message', { kind: 'error' }));
      fake.mend();
      await page.press('button', run.strings.again);
      await run.until(() => page.find('card', 'The Gold Rush'));
      // The server knows nothing more of them: their name over what they are in, as before.
      expect(page.find('detail', 'Charlie Chaplin').props.text).toBeUndefined();
      expect(page.find('detail', 'Charlie Chaplin').props.facts).toBeUndefined();
    });
  });

  test('what a person is in does not wait for who they are', async () => {
    const fake = fakeJellyfin();
    fake.slow(new RegExp(`^/Items/${ID.keaton}$`), 1500);
    await watch(viewer(fake), async (run) => {
      const s = run.strings;
      const page = await run.mount({ kind: 'search', query: 'general' });
      await page.press(await run.until(() => page.find('card', 'The General')));
      const cast = await run.until(() => page.find('shelf', s['title.cast']));
      await page.press(cardsIn(cast)[0]);
      await run.until(() => page.find('grid', s['person.movies']));
      expect(page.find('detail', 'Buster Keaton').props.text).toBeUndefined();
      await run.until(() => page.find('detail', 'Buster Keaton').props.text);
    });
  });

  test('where a film was stopped shows on its card in the library, the cards read again in one question', async () => {
    const fake = fakeJellyfin();
    await watch(viewer(fake, { tab: 'libraries' }), async (run) => {
      const page = await library(run, 'Movies', 4);
      const charade = () => page.find('card', 'Charade');
      expect(charade().props.watched).toBeUndefined();
      expect(charade().props.progress).toBeUndefined();
      const asked = lists(fake).length;

      const film = await run.open({ key: ID.charade, source: SERVER_ID });
      expect(film?.key).toBe(ID.charade);
      await run.playback({ type: 'started', key: ID.charade, source: film!.source });
      await run.playback({ type: 'stopped', key: ID.charade, source: film!.source, position: 2100 });
      // The cards on screen are read again in one question, and stand where they stood.
      await run.until(() => charade().props.progress === 0.5);
      expect(lists(fake).length).toBe(asked + 1);
      expect(lists(fake).at(-1)!.query).toMatchObject({ startIndex: '0', limit: '60' });
      expect(fake.mark(ID.charade).PlaybackPositionTicks).toBe(2100 * TICKS);
    });
  });
});
