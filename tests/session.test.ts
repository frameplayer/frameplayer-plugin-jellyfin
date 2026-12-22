// Signing in and out, against the pretend server of `fake-jellyfin.ts`: the address, the name and password, Quick
// Connect, a sign-in the server took back, an address the viewer took back.

import { describe, expect, test } from 'bun:test';
import { startPlugin } from '@frameplayer/plugin/test';
import { isHomeName, playerSince, serverAddress } from '../src/lib/util';
import { fakeJellyfin, SERVER, SERVER_ID, SERVER_NAME, SERVER_VERSION, USER } from './fake-jellyfin';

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

const signInTitle = (run: Run) => run.strings['signin.title'].replace('{server}', SERVER_NAME);
const addressField = (page: Awaited<ReturnType<Run['mount']>>) => page.find('input', { kind: 'url' });

async function typeAddress(run: Run, text: string) {
  const page = await run.mount();
  await page.type(addressField(page), text);
  await page.press('button', run.strings['signin.next']);
  return page;
}

async function signInAs(run: Run, name: string, password: string) {
  const page = await run.mount();
  await page.type(page.find('input', run.strings['signin.username']), name);
  await page.type(page.find('input', { kind: 'password' }), password);
  await page.press('button', { submit: true });
  return page;
}

describe('the server address', () => {
  test('an address typed is asked of the player, and the server found is named over the sign-in form', async () => {
    const fake = fakeJellyfin();
    await watch({ fetch: fake.fetch, origins: [SERVER], requestOrigin: () => true }, async (run) => {
      const page = await typeAddress(run, '192.168.1.20');
      await run.until(() => page.find('heading', signInTitle(run)));
      expect(run.asked).toEqual([SERVER]);
      expect(page.text).toContain(SERVER);
      await run.until(() => run.storage.account && !('asked' in run.storage));
      const found = { server: SERVER, serverId: SERVER_ID, serverName: SERVER_NAME, version: SERVER_VERSION };
      expect(run.storage.account).toEqual({ ...found, deviceId: run.storage.deviceId });
      expect(run.storage.deviceId).toMatch(/^[0-9a-f]{32}$/);
      // Who the server is was asked once, and before any sign-in.
      expect(fake.requests.map((r) => [r.method, r.path, r.token])).toEqual([['GET', '/System/Info/Public', '']]);
      expect(fake.requests[0].authorization).toContain(`DeviceId="${run.storage.deviceId}"`);
    });
  });

  test('an address the viewer does not allow is refused under the field, in the player\'s words', async () => {
    const fake = fakeJellyfin();
    await watch({ fetch: fake.fetch, origins: [SERVER], requestOrigin: () => false }, async (run) => {
      const page = await typeAddress(run, SERVER);
      await run.until(() => addressField(page).props.error === run.strings['error.not_allowed']);
      expect(run.asked).toEqual([SERVER]);
      expect(run.storage.asked).toBeUndefined();
      expect(run.storage.account).toBeUndefined();
      expect(fake.requests).toEqual([]);
    });
  });

  // The player's refusal is words for the log, which may change: the reason shown is read from the address alone.
  const refuse = () => {
    throw new Error('refused, in words the plugin does not read');
  };

  test('a server at home is found by its name on the network', async () => {
    for (const [typed, server] of [['nas', 'http://nas:8096'], ['http://nas:8096', 'http://nas:8096'], ['media.local', 'http://media.local:8096']] as const) {
      const fake = fakeJellyfin();
      const named = (url: string, init?: RequestInit) => fake.fetch(url.replace(server, SERVER), init);
      await watch({ fetch: named, origins: [server], requestOrigin: () => true }, async (run) => {
        const page = await typeAddress(run, typed);
        await run.until(() => page.find('heading', signInTitle(run)));
        expect(run.asked).toEqual([server]);
        await run.until(() => run.storage.account);
        expect(run.storage.account.server).toBe(server);
      });
    }
  });

  test('a name the home network does not answer for is said so, with the way by digits', async () => {
    for (const [typed, asked] of [['nas', 'http://nas:8096'], ['media.local', 'http://media.local:8096'], ['https://tv.lan', 'https://tv.lan']] as const) {
      await watch({ requestOrigin: refuse }, async (run) => {
        const page = await typeAddress(run, typed);
        await run.until(() => addressField(page).props.error === run.strings['error.home_name']);
        expect(run.asked).toEqual([asked]);
        expect(run.storage.asked).toBeUndefined();
      });
    }
  });

  test('any other name the player refuses is one nothing answers for', async () => {
    await watch({ requestOrigin: refuse }, async (run) => {
      const page = await typeAddress(run, 'nas.example.com');
      await run.until(() => addressField(page).props.error === run.strings['error.no_name']);
      expect(run.storage.asked).toBeUndefined();
    });
  });

  test('a name of the home network is told by its shape', () => {
    for (const home of ['http://nas:8096', 'http://media.local:8096', 'https://tv.lan', 'http://box.home.arpa', 'http://NAS.Internal:8096', 'http://nas.home']) expect(isHomeName(home)).toBe(true);
    for (const other of ['http://192.168.1.20:8096', 'http://localhost:8096', 'http://[fd00::1]:8096', 'https://media.example.net', 'https://local.example.com', 'not an address']) expect(isHomeName(other)).toBe(false);
  });

  test('what is no address is said so under the field, and the player is not asked', async () => {
    await watch({ requestOrigin: () => true }, async (run) => {
      const page = await typeAddress(run, 'ftp://nowhere');
      await run.until(() => addressField(page).props.error === run.strings['error.address']);
      expect(run.asked).toEqual([]);
      expect(run.storage.asked).toBeUndefined();
    });
  });

  test('after the player started the plugin again for the address, the sign-in form names the server with nothing typed', async () => {
    const fake = fakeJellyfin();
    await watch({ fetch: fake.fetch, storage: { asked: SERVER }, origins: [SERVER], granted: SERVER }, async (run) => {
      const page = await run.mount();
      await run.until(() => page.find('heading', signInTitle(run)));
      expect(page.find('input', run.strings['signin.username'])).toBeTruthy();
      expect(run.asked).toEqual([]);
      await run.until(() => !('asked' in run.storage));
      expect(run.storage.account.serverId).toBe(SERVER_ID);
      expect(fake.sent('GET', '/System/Info/Public').length).toBe(1);
    });
  });

  test('a server that is off when the plugin starts again is said so, and the address stays to be tried next time', async () => {
    const fake = fakeJellyfin();
    fake.fail('network');
    await watch({ fetch: fake.fetch, storage: { asked: SERVER }, origins: [SERVER], granted: SERVER }, async (run) => {
      const page = await run.mount();
      await run.until(() => page.find('text', { tone: 'error', text: run.strings['error.unreachable'] }));
      expect(addressField(page).props.value).toBe(SERVER);
      expect(run.storage.asked).toBe(SERVER);
      expect(run.storage.account).toBeUndefined();
    });
  });

  test('an address with something else than Jellyfin at it is told "no Jellyfin server at this address"', async () => {
    const page = async () => new Response('<html><body>It works!</body></html>', { headers: { 'Content-Type': 'text/html' } });
    await watch({ fetch: page, origins: ['https://media.example.net'], requestOrigin: () => true }, async (run) => {
      const section = await typeAddress(run, 'media.example.net');
      await run.until(() => addressField(section).props.error === run.strings['error.not_jellyfin']);
      expect(run.strings['error.not_jellyfin']).toBe('There is no Jellyfin server at this address');
      expect(run.asked).toEqual(['https://media.example.net']);
      await run.until(() => !('asked' in run.storage));
      expect(run.storage.account).toBeUndefined();
    });
  });

  test('a server that answers with an error is told as one that did not answer', async () => {
    const fake = fakeJellyfin();
    fake.fail(502);
    await watch({ fetch: fake.fetch, origins: [SERVER], requestOrigin: () => true }, async (run) => {
      const page = await typeAddress(run, SERVER);
      await run.until(() => addressField(page).props.error === run.strings['error.unreachable']);
      expect(run.storage.account).toBeUndefined();
    });
  });

  test('an address as typed is made whole: a port for a server at home, https for a public name, the path kept', () => {
    const made: Record<string, string | null> = {
      nas: 'http://nas:8096',
      '  NAS ': 'http://nas:8096',
      localhost: 'http://localhost:8096',
      'nas.local': 'http://nas.local:8096',
      '192.168.1.20': 'http://192.168.1.20:8096',
      '192.168.1.20:8920': 'https://192.168.1.20:8920',
      '192.168.1.20:8097': 'http://192.168.1.20:8097',
      'media.example.net:443': 'https://media.example.net',
      'https://media.example.net/web/index.html#/home.html': 'https://media.example.net',
      'media.example.net/jellyfin/web/': 'https://media.example.net/jellyfin',
      '[::1]': 'http://[::1]:8096',
      'media.example.net': 'https://media.example.net',
      'media.example.net:8096': 'http://media.example.net:8096',
      'media.example.net/jellyfin': 'https://media.example.net/jellyfin',
      'https://media.example.net/jellyfin/': 'https://media.example.net/jellyfin',
      'https://media.example.net:8920': 'https://media.example.net:8920',
      'http://media.example.net': 'http://media.example.net:8096',
      // A port typed is kept, the usual one of the scheme too.
      'http://media.example.net:80': 'http://media.example.net',
      'HTTP://192.168.1.20:8096/': 'http://192.168.1.20:8096',
      '': null,
      '   ': null,
      'not an address': null,
      'ftp://nas': null,
      'http://': null,
      'demo:secret@nas': null,
      'https://demo@media.example.net': null,
    };
    for (const [typed, address] of Object.entries(made)) expect(serverAddress(typed), JSON.stringify(typed)).toBe(address);
    expect(serverAddress(undefined)).toBeNull();
  });
});

describe('signing in', () => {
  test('a wrong password is said under the form, and nothing is kept', async () => {
    const fake = fakeJellyfin();
    await watch({ fetch: fake.fetch, ...fake.signedOut() }, async (run) => {
      const page = await signInAs(run, USER.name, 'not-the-password');
      await run.until(() => page.find('form').props.error === run.strings['error.credentials']);
      expect(run.secrets.token).toBeUndefined();
      expect(run.storage.account.userId).toBeUndefined();
      expect(JSON.stringify([run.storage, run.synced, run.log])).not.toContain('not-the-password');
    });
  });

  test('without a name nothing is sent to the server', async () => {
    const fake = fakeJellyfin();
    await watch({ fetch: fake.fetch, ...fake.signedOut() }, async (run) => {
      const page = await signInAs(run, '  ', USER.password);
      await run.until(() => page.find('form').props.error === run.strings['error.username']);
      expect(fake.requests).toEqual([]);
    });
  });

  test('a server that does not answer the sign-in is said so under the form', async () => {
    const fake = fakeJellyfin();
    fake.fail('network');
    await watch({ fetch: fake.fetch, ...fake.signedOut() }, async (run) => {
      const page = await signInAs(run, USER.name, USER.password);
      await run.until(() => page.find('form').props.error === run.strings['error.unreachable']);
      expect(run.secrets.token).toBeUndefined();
    });
  });

  test('the name and password sign in: the token is kept in the keychain, the password nowhere', async () => {
    const fake = fakeJellyfin();
    await watch({ fetch: fake.fetch, ...fake.signedOut() }, async (run) => {
      const page = await signInAs(run, USER.name, USER.password);
      await run.until(() => run.secrets.token && run.storage.account.userId);
      expect(run.secrets).toEqual({ token: 'token-1' });
      expect(run.storage.account).toMatchObject({ server: SERVER, serverId: SERVER_ID, userId: USER.id, userName: USER.name });
      // The server's first page takes the form's place, asked for with the new token.
      await run.until(() => page.find('tabs') && page.find('shelf'));
      expect(page.query('input')).toBeNull();
      const kept = JSON.stringify([run.storage, run.synced, run.log]);
      expect(kept).not.toContain(USER.password);
      expect(kept).not.toContain('token-1');
      // The password went to the server once, in the sign-in's own body, and with no request after it.
      const [signIn, ...rest] = fake.requests;
      expect([signIn.method, signIn.path, signIn.body]).toEqual(['POST', '/Users/AuthenticateByName', { Username: USER.name, Pw: USER.password }]);
      expect(signIn.token).toBe('');
      expect(rest.length).toBeGreaterThan(0);
      for (const sent of rest) {
        expect(sent.token, sent.path).toBe('token-1');
        expect(JSON.stringify([sent.query, sent.body ?? null, sent.authorization]), sent.path).not.toContain(USER.password);
      }
    });
  });

  test('Quick Connect shows a code, and signs in once it is entered on another device', async () => {
    const fake = fakeJellyfin();
    // The plugin asks the server every three seconds: the test's clock runs faster.
    const interval = globalThis.setInterval;
    globalThis.setInterval = ((work: () => void, _every?: number) => interval(work, 5)) as typeof setInterval;
    try {
      await watch({ fetch: fake.fetch, ...fake.signedOut() }, async (run) => {
        const page = await run.mount();
        await page.press('button', run.strings['signin.quick']);
        const code = await run.until(() => page.find('code'));
        expect(code.props.value).toBe('123456');
        expect(page.query('input')).toBeNull();
        // Asked about, and not yet entered: still waiting.
        await run.until(() => fake.sent('GET', '/QuickConnect/Connect').length >= 2);
        expect(run.secrets.token).toBeUndefined();

        fake.approveQuick();
        await run.until(() => run.secrets.token && run.storage.account.userId);
        expect(run.secrets.token).toBe('token-1');
        expect(run.storage.account.userName).toBe(USER.name);
        await run.until(() => page.find('tabs'));
        expect(page.query('code')).toBeNull();
        expect(fake.sent('GET', '/QuickConnect/Connect')[0].query).toEqual({ secret: 'quick-secret-1' });
        expect(fake.sent('POST', '/Users/AuthenticateWithQuickConnect').map((r) => r.body)).toEqual([{ Secret: 'quick-secret-1' }]);
        expect(JSON.stringify([run.storage, run.log])).not.toContain('quick-secret-1');
      });
    } finally {
      globalThis.setInterval = interval;
    }
  });

  /** The pretend server at an `https` address under a path: a page of it is opened by any player. */
  const HTTPS = 'https://films.example.org/jellyfin';
  function onHttps(fake: ReturnType<typeof fakeJellyfin>): Options {
    const { storage } = fake.signedOut();
    return {
      fetch: (input: string | URL | Request, init?: RequestInit) => fake.fetch(String(input).replace(HTTPS, SERVER), init),
      storage: { ...storage, account: { ...storage.account, server: HTTPS } },
      origins: ['https://films.example.org'],
    };
  }

  test('the server’s own page for a Quick Connect code opens in the browser, the code in it', async () => {
    const fake = fakeJellyfin();
    // The plugin asks the server every three seconds: the test's clock runs faster.
    const interval = globalThis.setInterval;
    globalThis.setInterval = ((work: () => void, _every?: number) => interval(work, 5)) as typeof setInterval;
    try {
      await watch(onHttps(fake), async (run) => {
        const page = await run.mount();
        await page.press('button', run.strings['signin.quick']);
        await run.until(() => page.find('code'));
        expect(run.external).toEqual([]);
        await page.press('button', run.strings['quick.open']);
        expect(run.external).toEqual([`${HTTPS}/web/#/quickconnect?code=123456`]);
        // Still waiting: the code is entered there, and the sign-in goes on here.
        expect(page.find('code').props.value).toBe('123456');
        fake.approveQuick();
        await run.until(() => run.secrets.token && run.storage.account.userId);
        await run.until(() => page.find('tabs'));
      });
    } finally {
      globalThis.setInterval = interval;
    }
  });

  test('a server before 10.9 is opened at its older page, which takes no code from the address', async () => {
    const { connect } = await import('../src/jellyfin/api');
    const page = (version?: string) => connect({ server: SERVER, serverId: SERVER_ID, serverName: SERVER_NAME, version, deviceId: 'd1' }, null).quickConnectPage('123456');
    expect(page('10.8.13')).toBe(`${SERVER}/web/index.html#!/mypreferencesquickconnect.html`);
    for (const version of ['10.9.0', '12.4.0', undefined]) expect(page(version)).toBe(`${SERVER}/web/#/quickconnect?code=123456`);
  });

  test('a page the player does not open is given as an address to open by hand', async () => {
    const fake = fakeJellyfin();
    const asked: string[] = [];
    const refuse = (url: string) => (asked.push(url), Promise.reject(new Error('no browser')));
    await watch({ ...onHttps(fake), openExternal: refuse }, async (run) => {
      const page = await run.mount();
      await page.press('button', run.strings['signin.quick']);
      await run.until(() => page.find('code'));
      await page.press('button', run.strings['quick.open']);
      const address = `${HTTPS}/web/#/quickconnect?code=123456`;
      const said = run.strings['quick.by_hand'].replace('{address}', address);
      await run.until(() => page.query('text', said));
      expect(asked).toEqual([address]);
      // And in a box with the player's Copy button, not to be typed.
      expect(page.find('fp-copy').props.value).toBe(address);
      // The next code starts clean.
      await page.press('button', run.strings['quick.cancel']);
      await page.press('button', run.strings['signin.quick']);
      await run.until(() => page.find('code'));
      expect(page.query('text', said)).toBeNull();
      expect(page.query('fp-copy')).toBeNull();
      await page.press('button', run.strings['quick.cancel']);
    });
  });

  test('a page refused after the viewer went on to another code says nothing under the new one', async () => {
    const fake = fakeJellyfin();
    let refuse = (_e: Error) => {};
    const openExternal = () => new Promise<void>((_, reject) => (refuse = reject));
    await watch({ ...onHttps(fake), openExternal }, async (run) => {
      const page = await run.mount();
      await page.press('button', run.strings['signin.quick']);
      await run.until(() => page.find('code'));
      await page.press('button', run.strings['quick.open']);
      await page.press('button', run.strings['quick.cancel']);
      await page.press('button', run.strings['signin.quick']);
      await run.until(() => page.find('code'));
      refuse(new Error('no browser'));
      await run.until(() => JSON.stringify(run.log).includes('no browser'));
      expect(page.query('text', run.strings['quick.by_hand'].replace('{address}', `${HTTPS}/web/#/quickconnect?code=123456`))).toBeNull();
      await page.press('button', run.strings['quick.cancel']);
    });
  });

  test('a page refused in the library says nothing there once a search went on to another code', async () => {
    const fake = fakeJellyfin();
    const refuse = () => Promise.reject(new Error('no browser'));
    await watch({ ...onHttps(fake), openExternal: refuse }, async (run) => {
      const library = await run.mount();
      await library.press('button', run.strings['signin.quick']);
      await run.until(() => library.find('code'));
      await library.press('button', run.strings['quick.open']);
      await run.until(() => library.find('fp-copy'));
      const search = await run.mount({ kind: 'search', query: 'river' });
      // The same code, so the same address, in both.
      await run.until(() => search.find('fp-copy').props.value === library.find('fp-copy').props.value);
      await search.press('button', run.strings['quick.cancel']);
      await search.press('button', run.strings['signin.quick']);
      const code = await run.until(() => library.find('code'));
      expect(code.props.value).not.toBe('123456');
      expect(library.query('fp-copy')).toBeNull();
      expect(search.query('fp-copy')).toBeNull();
      await search.press('button', run.strings['quick.cancel']);
    });
  });

  test('a Quick Connect code is given up with Cancel, and the form is back', async () => {
    const fake = fakeJellyfin();
    await watch({ fetch: fake.fetch, ...fake.signedOut() }, async (run) => {
      const page = await run.mount();
      await page.press('button', run.strings['signin.quick']);
      await run.until(() => page.find('code'));
      await page.press('button', run.strings['quick.cancel']);
      expect(page.query('code')).toBeNull();
      expect(page.find('input', run.strings['signin.username'])).toBeTruthy();
    });
  });

  test('a server with Quick Connect switched off says so under the form', async () => {
    const fake = fakeJellyfin({ quickConnect: false });
    await watch({ fetch: fake.fetch, ...fake.signedOut() }, async (run) => {
      const page = await run.mount();
      await page.press('button', run.strings['signin.quick']);
      await run.until(() => page.find('form').props.error === run.strings['error.quick_off']);
      expect(page.query('code')).toBeNull();
      expect(fake.sent('POST', '/QuickConnect/Initiate')).toEqual([]);
    });
  });

  test('"Another server" goes back to the address, and forgets the server', async () => {
    const fake = fakeJellyfin();
    await watch({ fetch: fake.fetch, ...fake.signedOut() }, async (run) => {
      const page = await run.mount();
      await page.press('button', run.strings['signin.other_server']);
      await run.until(() => addressField(page));
      // The address they are leaving stands in the field, to be corrected.
      expect(addressField(page).props.value).toBe(SERVER);
      await run.until(() => !('account' in run.storage));
    });
  });

  test('the sign-in of one server is not offered to another found at the address', async () => {
    const fake = fakeJellyfin();
    const before = { server: SERVER, serverId: 'server-before', serverName: 'Cellar', deviceId: 'device-1', userId: 'user-before', userName: 'x' };
    const kept = { storage: { account: before, asked: SERVER }, secrets: { token: 'token-before' } };
    const options = { fetch: fake.fetch, ...kept, origins: [SERVER], granted: SERVER };
    await watch(options, async (run) => {
      const page = await run.mount();
      await run.until(() => page.find('heading', signInTitle(run)));
      await run.until(() => run.storage.account.serverId === SERVER_ID);
      expect(run.secrets.token).toBeUndefined();
      expect(run.storage.account.userId).toBeUndefined();
      expect(fake.requests.every((r) => r.token === '')).toBe(true);
    });
  });
});

describe('a sign-in that ended', () => {
  test('a token the server took back signs the viewer out at the next page, and the sign-in page says why', async () => {
    const fake = fakeJellyfin();
    const viewer = fake.signedIn();
    fake.revoke(viewer.secrets.token);
    await watch({ fetch: fake.fetch, ...viewer }, async (run) => {
      const page = await run.mount();
      await run.until(() => page.find('heading', signInTitle(run)));
      expect(page.find('text', { tone: 'error' }).text).toBe(run.strings['error.expired']);
      expect(run.strings['error.expired']).toContain('no longer accepts this sign-in');
      await run.until(() => !run.secrets.token && !run.storage.account.userId);
      // The server stays, for the next sign-in; it is not told of a sign-out it made itself.
      expect(run.storage.account.serverId).toBe(SERVER_ID);
      expect(fake.sent('POST', '/Sessions/Logout')).toEqual([]);
    });
  });

  test('signing in again after the server took the token back takes the words away', async () => {
    const fake = fakeJellyfin();
    const viewer = fake.signedIn();
    fake.revoke(viewer.secrets.token);
    await watch({ fetch: fake.fetch, ...viewer }, async (run) => {
      const page = await run.mount();
      await run.until(() => page.find('text', { tone: 'error' }));
      await page.type(page.find('input', run.strings['signin.username']), USER.name);
      await page.type(page.find('input', { kind: 'password' }), USER.password);
      await page.press('button', { submit: true });
      await run.until(() => page.find('shelf'));
      expect(run.secrets.token).toBe('token-2');
      expect(page.query('text', { tone: 'error' })).toBeNull();
    });
  });

  test('an address taken back in the player\'s settings draws the page that asks for it again, and the server is not asked', async () => {
    const fake = fakeJellyfin();
    await watch({ fetch: fake.fetch, ...fake.signedIn(), origins: [] }, async (run) => {
      const page = await run.mount();
      const message = page.find('message');
      expect(message.props.title).toBe(run.strings['blocked.title'].replace('{server}', SERVER_NAME));
      expect(message.props.text).toContain(SERVER);
      expect(page.query('tabs')).toBeNull();
      expect(fake.requests).toEqual([]);

      // The viewer says no to the player's question.
      await page.press('button', run.strings['blocked.allow']);
      await run.until(() => page.find('text', { tone: 'error', text: run.strings['error.not_allowed'] }));
      expect(run.asked).toEqual([SERVER]);
      expect(run.secrets.token).toBe('token-1');
    });
  });

  test('signing out from that page forgets the token, though the server cannot be told', async () => {
    const fake = fakeJellyfin();
    await watch({ fetch: fake.fetch, ...fake.signedIn(), origins: [] }, async (run) => {
      const page = await run.mount();
      await page.press('button', run.strings['blocked.sign_out']);
      await run.until(() => !run.secrets.token && !run.storage.account.userId);
      // Back at the first step, the address they had in the field.
      await run.until(() => addressField(page).props.value === SERVER);
      expect(fake.requests).toEqual([]);
    });
  });
});

test('a player before a beta is told from one at or after it, and anything else is a later player', () => {
  expect(playerSince('2.0.0-beta.103', 104)).toBe(false);
  expect(playerSince('2.0.0-beta.104', 104)).toBe(true);
  expect(playerSince('2.0.0-beta.110', 104)).toBe(true);
  expect(playerSince('2.0.0', 104)).toBe(true);
  expect(playerSince('2.1.3', 104)).toBe(true);
  expect(playerSince(undefined, 104)).toBe(true);
});
