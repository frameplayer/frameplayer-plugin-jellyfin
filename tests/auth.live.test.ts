// Signing in and out against a real Jellyfin server, through the pages a viewer sees: the address, the name and
// password, Quick Connect, the settings. Skipped unless a server is named:
//
//   dev/jellyfin-up.sh
//   JELLYFIN_URL=http://127.0.0.1:8096 JELLYFIN_USER=demo JELLYFIN_PASS=demo bun test tests/auth.live.test.ts
//
// It signs in as the account it is given and signs out again; nothing of the account or the library is changed.

import { describe, expect, test } from 'bun:test';
import { startPlugin } from '@frameplayer/plugin/test';

const URL_ = process.env.JELLYFIN_URL?.replace(/\/+$/, '');
const USER = process.env.JELLYFIN_USER ?? '';
const PASS = process.env.JELLYFIN_PASS ?? '';
const live = URL_ ? describe : describe.skip;

const AUTH = 'MediaBrowser Client="Frame Player", Device="Frame Player test", DeviceId="frameplayer-auth-test", Version="test"';

type Run = Awaited<ReturnType<typeof startPlugin>>;

live('signing in to a real server', () => {
  const start = () =>
    startPlugin({
      fetch: (url, init) => fetch(url, init),
      origins: [new URL(URL_!).origin],
      requestOrigin: () => true,
    });

  /** The server asked directly, as another device of the viewer's would. */
  const server = async (path: string, token = '', init: RequestInit = {}) => {
    const answer = await fetch(URL_ + path, {
      ...init,
      headers: { Authorization: token ? `${AUTH}, Token="${token}"` : AUTH, 'Content-Type': 'application/json', ...init.headers },
    });
    const text = await answer.text();
    if (!answer.ok) throw new Error(`${path}: ${answer.status} ${text.slice(0, 200)}`);
    return text ? JSON.parse(text) : null;
  };
  const accepts = async (token: string) => (await fetch(`${URL_}/Users/Me`, { headers: { Authorization: `${AUTH}, Token="${token}"` } })).status;

  /** The first step: the address typed and sent, up to the form that names the server. */
  async function toSignIn(run: Run) {
    const page = await run.mount();
    const s = run.strings;
    await run.until(() => page.query('input', { kind: 'url' }));
    expect(page.find('input', { kind: 'url' }).props.hint).toBe(s['signin.address_hint']);
    await page.type(page.find('input', { kind: 'url' }), URL_!);
    await page.press('button', s['signin.next']);
    const info = await (await fetch(`${URL_}/System/Info/Public`)).json();
    const title = s['signin.title'].replace('{server}', info.ServerName);
    await run.until(() => page.find('heading', title), { timeout: 10_000 });
    expect(page.text).toContain(URL_!);
    expect(run.asked).toEqual([URL_!]);
    expect(run.storage.account.serverId).toBe(info.Id);
    expect(run.storage.account.version).toBe(info.Version);
    expect(run.storage.account.userId).toBeUndefined();
    return page;
  }

  /** The settings page: the viewer signs out there, and the server no longer takes the token. */
  async function signOut(run: Run) {
    const token = run.secrets.token;
    const settings = await run.mount({ kind: 'settings' });
    await settings.press('button', run.strings['settings.sign_out']);
    await run.until(() => !run.secrets.token && !run.storage.account.userId, { timeout: 10_000 });
    expect(settings.text).toContain(run.strings['settings.signed_out']);
    expect(settings.query('button', run.strings['settings.sign_out'])).toBeNull();
    expect(await accepts(token)).toBe(401);
  }

  test('an address that is none is refused under the field', async () => {
    const run = await start();
    try {
      const page = await run.mount();
      await run.until(() => page.query('input', { kind: 'url' }));
      await page.type(page.find('input', { kind: 'url' }), 'ftp://nowhere');
      await page.press('button', run.strings['signin.next']);
      await run.until(() => page.find('input', { kind: 'url' }).props.error === run.strings['error.address']);
      expect(run.asked).toEqual([]);
      expect(run.errors).toEqual([]);
    } finally {
      await run.stop();
    }
  });

  test('the address, a wrong password, the right one, the settings, and out again', async () => {
    const run = await start();
    try {
      const s = run.strings;
      const page = await toSignIn(run);

      const wrong = `not-${PASS}-${Date.now()}`;
      await page.type(page.find('input', s['signin.username']), USER);
      await page.type(page.find('input', { kind: 'password' }), wrong);
      await page.press('button', s['signin.submit']);
      await run.until(() => page.find('form').props.error === s['error.credentials'], { timeout: 10_000 });
      expect(run.secrets.token).toBeUndefined();
      expect(run.errors).toEqual([]);

      await page.type(page.find('input', { kind: 'password' }), PASS);
      await page.press('button', s['signin.submit']);
      await run.until(() => run.secrets.token && run.storage.account?.userId, { timeout: 10_000 });
      expect(await accepts(run.secrets.token)).toBe(200);
      expect(run.storage.account.userName.toLowerCase()).toBe(USER.toLowerCase());
      // The password is kept nowhere. The user's name is, and a test account's password may be its name.
      const kept = JSON.stringify({ ...run.storage, account: { ...run.storage.account, userName: '' } }) + JSON.stringify(run.synced);
      expect(kept).not.toContain(wrong);
      if (PASS.length > 2) expect(kept).not.toContain(PASS);
      expect(kept).not.toContain(run.secrets.token);
      await run.until(() => !page.query('input', { kind: 'password' }));

      const settings = await run.mount({ kind: 'settings' });
      await run.until(() => settings.find('text', run.storage.account.userName));
      expect(settings.text).toContain(URL_!);
      expect(settings.text).toContain(run.storage.account.version);
      expect(settings.find('button', s['settings.sign_out']).props.kind).toBe('danger');
      const quality = settings.find('select', s['settings.quality']);
      expect(quality.props.value).toBe('0');
      expect(quality.props.choices[0].label).toBe(s['settings.quality_original']);
      expect(quality.props.choices.length).toBe(7);
      await settings.choose(quality, '6000000');
      await run.until(() => run.storage.prefs?.quality === 6_000_000);
      expect(settings.find('select', s['settings.quality']).props.value).toBe('6000000');

      await signOut(run);
      // The section is back at the sign-in form, for the same server.
      await run.until(() => page.find('input', { kind: 'password' }));
    } finally {
      await run.stop();
    }
  }, 60_000);

  test('Quick Connect: a code is shown, taken back, shown again, and signs in once entered on another device', async () => {
    const run = await start();
    let other = '';
    try {
      const s = run.strings;
      const page = await toSignIn(run);
      expect(await server('/QuickConnect/Enabled')).toBe(true);

      await page.press('button', s['signin.quick']);
      const first = (await run.until(() => page.find('code'), { timeout: 10_000 })).props.value;
      expect(first).toMatch(/^\d{6}$/);
      expect(page.find('code').props.label).toBe(s['quick.code']);
      expect(page.find('spinner').props.label).toBe(s['quick.waiting']);
      await page.press('button', s['quick.cancel']);
      await run.until(() => page.find('input', { kind: 'password' }));
      expect(page.query('code')).toBeNull();

      await page.press('button', s['signin.quick']);
      const code = (await run.until(() => page.find('code'), { timeout: 10_000 })).props.value;

      // Another device of the same user enters the code.
      const signed = await server('/Users/AuthenticateByName', '', { method: 'POST', body: JSON.stringify({ Username: USER, Pw: PASS }) });
      other = signed.AccessToken;
      expect(await server(`/QuickConnect/Authorize?code=${code}&userId=${signed.User.Id}`, other, { method: 'POST' })).toBe(true);

      await run.until(() => run.secrets.token && run.storage.account?.userId === signed.User.Id, { timeout: 20_000 });
      expect(run.secrets.token).not.toBe(other);
      expect(await accepts(run.secrets.token)).toBe(200);
      await run.until(() => !page.query('code'));

      await signOut(run);
    } finally {
      if (other) await server('/Sessions/Logout', other, { method: 'POST' }).catch(() => {});
      await run.stop();
    }
  }, 60_000);
});

// No server is asked here: the address was taken back, so the plugin may reach nothing.
describe('an address taken back in the settings', () => {
  const account = { server: 'http://192.168.1.20:8096', serverId: 's1', serverName: 'Attic', version: '10.10.3', deviceId: 'd1', userId: 'u1', userName: 'Ann' };

  test('the section says so and asks for it again; the settings say where to allow it', async () => {
    const asked: string[] = [];
    const run = await startPlugin({
      fetch: async () => new Response('', { status: 204 }),
      storage: { account },
      secrets: { token: 'kept' },
      requestOrigin: (origin: string) => (asked.push(origin), false),
    });
    try {
      const s = run.strings;
      const page = await run.mount();
      const message = await run.until(() => page.find('message'));
      expect(message.props.kind).toBe('warn');
      expect(message.props.title).toBe(s['blocked.title'].replace('{server}', 'Attic'));
      expect(message.props.text).toContain(account.server);
      expect(page.find('button', s['blocked.allow']).props.kind).toBe('primary');
      await page.press('button', s['blocked.allow']);
      await run.until(() => run.asked.length === 1);
      expect(run.asked[0]).toBe(account.server);

      const settings = await run.mount({ kind: 'settings' });
      expect(settings.text).toContain('Ann');
      expect(settings.text).toContain(s['settings.blocked']);

      await page.press('button', s['blocked.sign_out']);
      await run.until(() => !run.secrets.token && !run.storage.account.userId);
      // Signed out with the address still not allowed: the first step again, the address in its field.
      await run.until(() => page.find('input', { kind: 'url' }).props.value === account.server);
      expect(run.errors).toEqual([]);
    } finally {
      await run.stop();
    }
  });
});
