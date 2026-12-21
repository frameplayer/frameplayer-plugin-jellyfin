// The menu of a title's card on the pretend server of `fake-jellyfin.ts`: what it offers and where, what a choice tells
// the server, and that the cards on screen follow it.

import { describe, expect, test } from 'bun:test';
import { startPlugin } from '@frameplayer/plugin/test';
import { fakeJellyfin, ID, TICKS, type Fake } from './fake-jellyfin';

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
const titles = (node: Node) => cardsIn(node).map((c) => c.props.title);
const rows = (card: Node): string[] | undefined => (card.props.menu as { id: string }[] | undefined)?.map((row) => row.id);
const lists = (fake: Fake) => fake.sent('GET', '/Items');
const marked = (fake: Fake) => fake.requests.filter((r) => /^\/User(Played|Favorite)Items\//.test(r.path)).map((r) => [r.method, r.path]);

/** A library's page with its cards, from its card on the home page. */
async function library(run: Run, name: string): Promise<Surface> {
  const page = await run.mount();
  await page.press(await run.until(() => cardsIn(page.find('shelf', run.strings['tab.libraries'])).find((c) => c.props.title === name)));
  await run.until(() => cardsIn(page.find('grid', name)).length > 0);
  return page;
}

describe('what a card\'s menu offers', () => {
  test('the marks of a film, an episode and a series, each as the next press would set it', async () => {
    const fake = fakeJellyfin();
    fake.setMark(ID.charade, { IsFavorite: true });
    await watch(viewer(fake), async (run) => {
      const s = run.strings;
      const page = await run.mount();
      await run.until(() => page.find('shelf', s['home.next_up']));
      const [film] = cardsIn(page.find('shelf', s['home.continue']));
      expect(film.props.menu).toEqual([
        { id: 'watched', icon: 'check', label: s['mark.watched'] },
        { id: 'favorite', icon: 'heart', label: s['mark.favorite'] },
      ]);
      expect(rows(cardsIn(page.find('shelf', s['home.next_up']))[0])).toEqual(['watched', 'favorite']);
      const latest = (name: string) => page.find('shelf', s['home.latest'].replace('{name}', name));
      expect(rows(cardsIn(latest('Shows'))[0])).toEqual(['watched', 'favorite']);
      expect(rows(cardsIn(latest('Movies')).find((c) => c.props.title === 'Charade')!)).toEqual(['watched', 'unfavorite']);
      // A library has no marks, and its card no menu.
      for (const card of cardsIn(page.find('shelf', s['tab.libraries']))) expect([card.props.menu, card.listens.has('menu')]).toEqual([undefined, false]);
    });
  });

  test('nothing on a collection, a folder or a person, which have no marks on their pages', async () => {
    const fake = fakeJellyfin();
    await watch(viewer(fake), async (run) => {
      const page = await library(run, 'Clips');
      expect(cardsIn(page.find('grid', 'Clips')).map((c) => [c.props.title, rows(c)])).toEqual([['Garden', ['watched', 'favorite']], ['Holidays', undefined]]);
      const collections = await library(run, 'Collections');
      expect(rows(cardsIn(collections.find('grid', 'Collections'))[0])).toBeUndefined();
      const found = await run.mount({ kind: 'search', query: 'char' });
      const people = await run.until(() => found.find('shelf', run.strings['search.people']));
      expect(rows(cardsIn(people)[0])).toBeUndefined();
    });
  });
});

describe('a mark set in a card\'s menu', () => {
  test('a film watched leaves "Continue watching", nothing is opened, and the token stays in its header', async () => {
    const fake = fakeJellyfin();
    await watch(viewer(fake), async (run) => {
      const s = run.strings;
      const page = await run.mount();
      const card = await run.until(() => cardsIn(page.find('shelf', s['home.continue']))[0]);
      await page.menu(card, 'watched');
      await run.until(() => !page.query('shelf', s['home.continue']));
      expect(marked(fake)).toEqual([['POST', `/UserPlayedItems/${ID.friday}`]]);
      expect(fake.mark(ID.friday).Played).toBe(true);
      expect(page.query('detail')).toBeNull();
      expect(run.opened).toEqual([]);
      expect(fake.requests.every((r) => r.token === 'token-1' && !JSON.stringify([r.path, r.query]).includes('token-1'))).toBe(true);
    });
  });

  test('an older server is told by its own path', async () => {
    const fake = fakeJellyfin({ version: '10.8.13' });
    await watch(viewer(fake), async (run) => {
      const page = await run.mount();
      await page.menu(await run.until(() => cardsIn(page.find('shelf', run.strings['home.continue']))[0]), 'favorite');
      await run.until(() => fake.mark(ID.friday).IsFavorite);
      expect(fake.sent('POST', `/Users/user-1/FavoriteItems/${ID.friday}`).length).toBe(1);
    });
  });

  test('a favourite is said in a notice, and its card offers to take it out; taken out, it leaves the favourites', async () => {
    const fake = fakeJellyfin();
    fake.setMark(ID.general, { IsFavorite: true });
    await watch(viewer(fake), async (run) => {
      const s = run.strings;
      const page = await library(run, 'Movies');
      await page.menu('card', 'favorite', 'Charade');
      await run.until(() => rows(page.find('card', 'Charade'))![1] === 'unfavorite');
      expect(run.toasts.length).toBe(1);
      expect(JSON.stringify(run.toasts)).toContain(s['mark.favorited']);
      await page.fire('detail', 'back');
      await page.choose('tabs', 'favorites');
      const shelf = await run.until(() => page.find('shelf', s['favorites.movies']));
      expect(titles(shelf)).toEqual(['Charade', 'The General']);
      await page.menu(cardsIn(shelf)[0], 'unfavorite');
      await run.until(() => titles(page.find('shelf', s['favorites.movies'])).length === 1);
      await page.menu(cardsIn(page.find('shelf', s['favorites.movies']))[0], 'unfavorite');
      await run.until(() => page.find('message', s['favorites.empty_title']));
      expect(JSON.stringify(run.toasts.at(-1))).toContain(s['mark.unfavorited']);
    });
  });

  test('an episode watched has its tick in the season\'s list, and the button over the list goes on to the next', async () => {
    const fake = fakeJellyfin();
    await watch(viewer(fake), async (run) => {
      const s = run.strings;
      const page = await run.mount({ kind: 'search', query: 'hillbillies' });
      await page.press(await run.until(() => page.find('card', 'The Beverly Hillbillies')));
      const row = await run.until(() => page.find('card', '2. Getting Settled'));
      expect(row.props.watched).toBeUndefined();
      await page.menu(row, 'watched');
      await run.until(() => page.find('card', '2. Getting Settled').props.watched && page.find('button', s['play.play_episode'].replace('{code}', 'S2 E1')));
      expect(rows(page.find('card', '2. Getting Settled'))).toEqual(['unwatched', 'favorite']);
      expect(run.opened).toEqual([]);
      await page.menu('card', 'unwatched', '2. Getting Settled');
      await run.until(() => !page.find('card', '2. Getting Settled').props.watched);
      expect(fake.mark(ID.s1e2).Played).toBe(false);
    });
  });

  test('what was found by the search follows a mark, and a collection\'s films do', async () => {
    const fake = fakeJellyfin();
    await watch(viewer(fake), async (run) => {
      const found = await run.mount({ kind: 'search', query: 'charade' });
      await page_(run, found, 'Charade');
      const page = await library(run, 'Collections');
      await page.press('card', 'Silent Classics');
      await run.until(() => page.find('card', 'The General'));
      await page_(run, page, 'The General');
    });
    async function page_(run: Run, page: Surface, name: string) {
      await page.menu(await run.until(() => page.find('card', name)), 'watched');
      await run.until(() => page.find('card', name).props.watched);
      expect(rows(page.find('card', name))![0]).toBe('unwatched');
    }
  });

  test('of a random order and of "More like this" the marked card alone is read again, where it stands', async () => {
    const fake = fakeJellyfin();
    const random = { sortBy: 'Random', descending: false, unplayed: false, favorite: false, genre: '' };
    await watch(viewer(fake, { views: { [ID.movies]: random } }), async (run) => {
      const page = await library(run, 'Movies');
      const order = titles(page.find('grid', 'Movies'));
      const asked = lists(fake).length;
      await page.menu('card', 'watched', 'Charade');
      await run.until(() => page.find('card', 'Charade').props.watched);
      expect(titles(page.find('grid', 'Movies'))).toEqual(order);
      expect(lists(fake).slice(asked).map((r) => r.query.ids)).toEqual([ID.charade]);

      await page.press('card', 'Charade');
      const similar = () => page.find('shelf', run.strings['title.similar']);
      const alike = await run.until(() => titles(similar()));
      expect(alike).toContain('The General');
      const general = () => cardsIn(similar()).find((c) => c.props.title === 'The General')!;
      await page.menu(general(), 'watched');
      await run.until(() => general().props.watched);
      expect(titles(similar())).toEqual(alike);
      expect(fake.sent('GET', `/Items/${ID.charade}/Similar`).length).toBe(1);
      // Back in the library, whose own cards were not on screen meanwhile.
      await page.fire('detail', 'back');
      await run.until(() => page.find('card', 'The General').props.watched);
      expect(titles(page.find('grid', 'Movies'))).toEqual(order);
    });
  });

  test('a list too long to be read again whole keeps its place, with the marked card as it is now', async () => {
    const fake = fakeJellyfin({ films: 340 });
    await watch(viewer(fake), async (run) => {
      const page = await library(run, 'Movies');
      const count = () => cardsIn(page.find('grid', 'Movies')).length;
      while (count() <= 300) {
        const had = count();
        await page.fire('grid', 'end');
        await run.until(() => count() > had);
      }
      const had = count();
      const asked = lists(fake).length;
      await page.menu('card', 'watched', 'Reel 07');
      await run.until(() => page.find('card', 'Reel 07').props.watched);
      expect(count()).toBe(had);
      expect(lists(fake).slice(asked).map((r) => r.query.ids)).toEqual(['reel-07']);
    });
  });

  test('a card the filter no longer passes leaves a long list, and the next page misses no film', async () => {
    const fake = fakeJellyfin({ films: 400 });
    const unwatched = { sortBy: 'SortName', descending: false, unplayed: true, favorite: false, genre: '' };
    await watch(viewer(fake, { views: { [ID.movies]: unwatched } }), async (run) => {
      const page = await library(run, 'Movies');
      const names = () => titles(page.find('grid', 'Movies')) as string[];
      const more = async () => {
        const had = names().length;
        await page.fire('grid', 'end');
        await run.until(() => names().length > had);
      };
      while (names().length <= 300) await more();
      await page.menu('card', 'watched', 'Reel 07');
      await run.until(() => !names().includes('Reel 07'));
      while (names().length < 402) await more();
      // Every film there is but the one watched before and the one watched now.
      expect(new Set(names()).size).toBe(402);
    });
  });

  test('a late answer about one card does not undo a newer reading of the list', async () => {
    const fake = fakeJellyfin();
    const random = { sortBy: 'Random', descending: false, unplayed: false, favorite: false, genre: '' };
    // The answer about the card alone waits until the test lets it go.
    let release = () => {};
    const held = new Promise<void>((done) => (release = done));
    const slow: typeof fake.fetch = async (url, init) => {
      const answer = await fake.fetch(url, init);
      if (new URL(url).searchParams.get('ids')) await held;
      return answer;
    };
    await watch({ ...viewer(fake, { views: { [ID.movies]: random } }), fetch: slow }, async (run) => {
      const page = await library(run, 'Movies');
      await page.menu('card', 'watched', 'Charade');
      await run.until(() => lists(fake).some((r) => r.query.ids === ID.charade));
      await page.choose(page.find('select', run.strings['library.sort']), 'SortName');
      await run.until(() => page.query('card', 'Charade')?.props.watched);
      await page.menu('card', 'unwatched', 'Charade');
      await run.until(() => !page.find('card', 'Charade').props.watched);
      release();
      await run.settle();
      await new Promise((done) => setTimeout(done, 50));
      expect(page.find('card', 'Charade').props.watched).toBeUndefined();
    });
  });

  test('a mark set while the viewer scrolls on is on its card, and the next films come', async () => {
    const fake = fakeJellyfin({ films: 100 });
    await watch(viewer(fake), async (run) => {
      const page = await library(run, 'Movies');
      fake.slow(/^\/Items$/, 200);
      await page.menu('card', 'watched', 'Charade');
      // The cards are being read again as the next page is asked for: its question is the newer one.
      await page.fire('grid', 'end');
      await run.until(() => page.find('card', 'Charade').props.watched && cardsIn(page.find('grid', 'Movies')).length === 104);
    });
  });

  test('an episode\'s mark is counted on its series\' card in a list that is not read again whole', async () => {
    const fake = fakeJellyfin();
    const random = { sortBy: 'Random', descending: false, unplayed: false, favorite: false, genre: '' };
    await watch(viewer(fake, { views: { [ID.shows]: random } }), async (run) => {
      const page = await library(run, 'Shows');
      expect(page.find('card', 'The Beverly Hillbillies').props.badge).toBe('4');
      await page.press('card', 'The Beverly Hillbillies');
      await page.menu(await run.until(() => page.find('card', '2. Getting Settled')), 'watched');
      await run.until(() => page.find('card', '2. Getting Settled').props.watched);
      await page.fire('detail', 'back');
      await run.until(() => page.find('card', 'The Beverly Hillbillies').props.badge === '3');
    });
  });

  test('one the server did not take is said in a notice, and the card stays as it was', async () => {
    const fake = fakeJellyfin();
    fake.setMark(ID.charade, { PlaybackPositionTicks: 60 * TICKS });
    await watch(viewer(fake), async (run) => {
      const page = await library(run, 'Movies');
      fake.fail(500, /Items\/charade$/);
      const asked = lists(fake).length;
      await page.menu('card', 'watched', 'Charade');
      await run.until(() => run.toasts.length === 1);
      expect(JSON.stringify(run.toasts)).toContain(run.strings['error.unreachable']);
      await run.settle();
      expect(rows(page.find('card', 'Charade'))).toEqual(['watched', 'favorite']);
      expect(lists(fake).length).toBe(asked);
    });
  });
});
