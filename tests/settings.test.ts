// The plugin's page in the player's settings, and its words in every language, against the pretend server of
// `fake-jellyfin.ts`.

import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { startPlugin } from '@frameplayer/plugin/test';
import { fakeJellyfin, ID, SERVER, SERVER_ID, SERVER_NAME, SERVER_VERSION, USER, type Fake } from './fake-jellyfin';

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

describe('the settings', () => {
  test('the settings say who is signed in, on which server and where it is', async () => {
    const fake = fakeJellyfin();
    await watch(viewer(fake), async (run) => {
      const s = run.strings;
      const page = await run.mount({ kind: 'settings' });
      expect(page.find('text', { strong: true }).text).toBe(USER.name);
      expect(page.find('text', s['settings.server_version'].replace('{server}', SERVER_NAME).replace('{version}', SERVER_VERSION))).toBeTruthy();
      expect(page.find('text', SERVER).props.tone).toBe('muted');
      expect(page.find('button', s['settings.sign_out']).props.kind).toBe('danger');
      expect(page.text).not.toContain(s['settings.blocked']);
      // Nothing of it needs the server.
      expect(fake.requests).toEqual([]);
    });
  });

  test('the quality chosen is kept, and is the most the server is asked for from then on', async () => {
    const fake = fakeJellyfin();
    await watch(viewer(fake), async (run) => {
      const s = run.strings;
      const page = await run.mount({ kind: 'settings' });
      const quality = page.find('select', s['settings.quality']);
      expect(quality.props.value).toBe('0');
      const values = quality.props.choices.map((c: { value: string }) => c.value);
      expect(values).toEqual(['0', '40000000', '20000000', '10000000', '6000000', '3000000', '1500000']);
      expect(quality.props.choices[0].label).toBe(s['settings.quality_original']);
      expect(quality.props.choices[6].label).toBe(s['settings.quality_1_5']);

      await page.choose(quality, '1500000');
      await run.until(() => run.storage.prefs?.quality === 1_500_000);
      expect(page.find('select', s['settings.quality']).props.value).toBe('1500000');
      const film = await run.open({ key: ID.charade, source: SERVER_ID });
      expect(new URL(film!.url!).pathname).toContain('master.m3u8');
      expect(fake.sent('POST', /\/PlaybackInfo$/)[0].body.MaxStreamingBitrate).toBe(1_500_000);

      // Back to the file as it is: no limit of the plugin's is sent.
      await page.choose(page.find('select', s['settings.quality']), '0');
      await run.until(() => run.storage.prefs?.quality === 0);
      expect(new URL((await run.open({ key: ID.charade, source: SERVER_ID }))!.url!).pathname).toContain('stream.mkv');
    });
  });

  test('a quality kept that is none of the choices is taken for the file as it is', async () => {
    const fake = fakeJellyfin();
    await watch(viewer(fake, { quality: 123 }), async (run) => {
      const page = await run.mount({ kind: 'settings' });
      expect(page.find('select', run.strings['settings.quality']).props.value).toBe('0');
    });
  });

  test('"Sign out" tells the server, forgets the token and leaves the server for the next sign-in', async () => {
    const fake = fakeJellyfin();
    await watch(viewer(fake), async (run) => {
      const s = run.strings;
      const section = await run.mount();
      await run.until(() => section.find('shelf'));
      const page = await run.mount({ kind: 'settings' });
      await page.press('button', s['settings.sign_out']);
      await run.until(() => !run.secrets.token && !run.storage.account.userId);
      expect(fake.sent('POST', '/Sessions/Logout').map((r) => r.token)).toEqual(['token-1']);
      expect(fake.accepts('token-1')).toBe(false);
      expect(run.storage.account).toMatchObject({ server: SERVER, serverId: SERVER_ID });
      expect(run.storage.account.userName).toBeUndefined();

      expect(page.find('text', s['settings.signed_out'])).toBeTruthy();
      expect(page.query('button', s['settings.sign_out'])).toBeNull();
      // The section, open beside the settings, is at the sign-in for the same server, with no complaint.
      expect(section.find('heading', s['signin.title'].replace('{server}', SERVER_NAME))).toBeTruthy();
      expect(section.query('text', { tone: 'error' })).toBeNull();
      expect(section.query('shelf')).toBeNull();
    });
  });

  test('a server that is off does not keep the viewer signed in when they sign out', async () => {
    const fake = fakeJellyfin();
    fake.fail('network');
    await watch(viewer(fake), async (run) => {
      const page = await run.mount({ kind: 'settings' });
      await page.press('button', run.strings['settings.sign_out']);
      await run.until(() => !run.secrets.token && !run.storage.account.userId);
      expect(page.find('text', run.strings['settings.signed_out'])).toBeTruthy();
    });
  });

  test('the settings of a signed-out viewer say that nobody is signed in, and still offer the quality', async () => {
    const fake = fakeJellyfin();
    await watch({ fetch: fake.fetch, ...fake.signedOut() }, async (run) => {
      const page = await run.mount({ kind: 'settings' });
      expect(page.find('text', run.strings['settings.signed_out'])).toBeTruthy();
      expect(page.query('button', run.strings['settings.sign_out'])).toBeNull();
      expect(page.find('select', run.strings['settings.quality'])).toBeTruthy();
    });
  });

  test('the settings say when the server\'s address was taken back', async () => {
    const fake = fakeJellyfin();
    await watch({ ...viewer(fake), origins: [] }, async (run) => {
      const page = await run.mount({ kind: 'settings' });
      expect(page.find('text', { tone: 'warn' }).text).toBe(run.strings['settings.blocked']);
      expect(page.find('button', run.strings['settings.sign_out'])).toBeTruthy();
    });
  });
});

describe('the words', () => {
  const words = (locale: string): Record<string, string> =>
    JSON.parse(readFileSync(join(import.meta.dir, '..', 'locales', `${locale}.json`), 'utf8'));
  const blanks = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort();
  const en = words('en');

  for (const locale of ['ru', 'zh']) {
    test(`every word of the plugin is there in ${locale}, with the same blanks to fill`, () => {
      const other = words(locale);
      expect(Object.keys(en).filter((key) => !(key in other))).toEqual([]);
      expect(Object.keys(other).filter((key) => !(key in en))).toEqual([]);
      expect(Object.keys(en).filter((key) => !String(other[key] ?? '').trim())).toEqual([]);
      expect(Object.keys(en).filter((key) => String(blanks(en[key])) !== String(blanks(other[key] ?? '')))).toEqual([]);
    });

    test(`the section, a title and the settings are drawn in ${locale}`, async () => {
      const fake = fakeJellyfin();
      await watch({ ...viewer(fake), locale }, async (run) => {
        const s = run.strings;
        expect(s['home.continue']).toBe(words(locale)['home.continue']);
        expect(s['home.continue']).not.toBe(en['home.continue']);
        const page = await run.mount();
        await run.until(() => page.find('shelf', s['home.continue']));
        expect(page.find('shelf', s['home.latest'].replace('{name}', 'Movies'))).toBeTruthy();
        const tabs = page.find('tabs').props.choices.map((c: { label: string }) => c.label);
        expect(tabs).toEqual([s['tab.home'], s['tab.libraries'], s['tab.favorites']]);

        await page.press('card', 'Charade');
        await run.until(() => page.find('button', s['play.play']));
        // A length of time is said in the language's own way.
        expect(page.find('detail', 'Charade').props.facts).toContain(s['time.hours_minutes'].replace('{h}', '1').replace('{m}', '10'));
        expect(page.find('select', s['pick.subtitles']).props.choices[1].label).toBe(s['pick.off']);

        const settings = await run.mount({ kind: 'settings' });
        expect(settings.find('button', s['settings.sign_out'])).toBeTruthy();
        expect(settings.find('select', s['settings.quality']).props.choices[0].label).toBe(s['settings.quality_original']);
      });
    });
  }

  test('the language changed in the player while the section is open changes its words', async () => {
    const fake = fakeJellyfin();
    await watch(viewer(fake), async (run) => {
      const page = await run.mount();
      await run.until(() => page.find('shelf', en['home.continue']));
      await run.setLocale('ru');
      expect(page.find('shelf', words('ru')['home.continue'])).toBeTruthy();
      expect(page.query('shelf', en['home.continue'])).toBeNull();
    });
  });
});
