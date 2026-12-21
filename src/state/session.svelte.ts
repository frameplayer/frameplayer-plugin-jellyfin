// The viewer's Jellyfin server as the plugin sees it: where it is and who is signed in. One instance for every
// surface of the plugin (its section, its search, its settings), which run in one isolate.
//
// The address is the viewer's, and the player lets the plugin reach it only once they allow it (`requestOrigin`).
// When they agree the plugin starts again, so the address is kept in the store before the question, and the new
// start goes on from it (`load`).

import { app, log, requestOrigin, secrets, storage, t } from '@frameplayer/plugin';
import { connect, Unauthorized, type Api } from '../jellyfin/api';
import { isDigits, isHomeName, newDeviceId, originOf, playerSince, serverAddress } from '../lib/util';

/** The server once it was found, the user once signed in. Kept in `storage`; the token is in `secrets`. */
export interface Account {
  server: string;
  serverId: string;
  serverName: string;
  /** The server's version, "10.10.3". */
  version?: string;
  deviceId: string;
  userId?: string;
  userName?: string;
}

/** How long a Quick Connect code is waited on, and how often the server is asked. */
const QUICK_MS = 5 * 60 * 1000;
const QUICK_EVERY_MS = 3000;
/** How many items that changed are remembered (`movedSince`). */
const MOVED = 100;

const allowedNow = (server: string | undefined): boolean => !!server && app.origins.some((o) => originOf(o) === originOf(server));

/**
 * The address a server typed as `server` is reached at now: itself when its origin is allowed, else the one the
 * player has just granted in its place (`app.granted`), with the typed path kept (`/jellyfin`); null when neither.
 */
function reachedAs(server: string): string | null {
  if (allowedNow(server)) return server;
  if (!app.granted) return null;
  return originOf(app.granted) + new URL(server).pathname.replace(/\/+$/, '');
}

/**
 * Why the player refused an address before it asked the viewer, which it says in words meant for the log alone. Which
 * refusal it was is told by the address: a name only the home network answers for (`nas`, `media.local`) was not found
 * there, or leads out of it, and a player before 2.0.0-beta.118 lets no plugin reach one at all; any other address that
 * got this far is well formed, so nothing answered for its name.
 */
export function whyRefused(server: string): string {
  if (!isHomeName(server)) return t('error.no_name');
  return playerSince(app.version, 118) ? t('error.home_name') : t('error.digits');
}

class Session {
  account = $state.raw<Account | null>(null);
  token = $state('');
  /** What is kept was read: until then nothing is known, and a page shows a spinner. */
  ready = $state(false);
  /** The address the viewer gave is being asked who it is. */
  finding = $state(false);
  /** A Quick Connect under way: the code to enter elsewhere. */
  quick = $state.raw<{ code: string } | null>(null);
  /** Why the viewer is not signed in though they were, or why their address could not be used: in their words. */
  problem = $state('');
  /** The address typed last, to fill the field with after the plugin started again. */
  typed = $state('');
  /** Moves on when what the server knows of the viewer changed (a film ended, a mark was set): pages that show it ask again. */
  revision = $state(0);

  /** The server, to ask. Null before an address is known. */
  api: Api | null = $derived(this.account ? connect(this.account, this.token || null) : null);
  signedIn = $derived(!!(this.account?.userId && this.token));
  /** Whether the player still lets the plugin reach the server: the viewer can take the address back in the settings. */
  allowed = $derived(allowedNow(this.account?.server));

  /** Moves on with every change of server or user: an answer for an earlier one is nobody's. */
  #epoch = 0;
  #quickTimer: ReturnType<typeof setInterval> | undefined;
  /** The items `touch` was told of, the last ones, each with the revision it made. */
  #moved: { id: string; at: number }[] = [];

  /** Reads what is kept. Short: the first screen waits for it, so the server is asked after it, not in it. */
  async load(): Promise<void> {
    const [saved, token, asked] = await Promise.all([storage.get('account'), secrets.get('token').catch(() => undefined), storage.get('asked')]);
    if (saved?.server && saved.deviceId && saved.serverId) {
      this.account = saved;
      this.token = saved.userId ? (token ?? '') : '';
    }
    // An address asked about before the plugin started again: allowed now, so it is found.
    if (typeof asked === 'string' && asked) {
      this.typed = asked;
      const reached = reachedAs(asked);
      // Nobody waits for this one: why it failed is said on the sign-in page.
      if (reached) void this.#find(reached).catch((e) => (this.problem = (e as Error).message));
      else await storage.remove('asked');
    }
    this.ready = true;
  }

  async #deviceId(): Promise<string> {
    let id = await storage.get('deviceId');
    if (!id) {
      id = newDeviceId();
      await storage.set('deviceId', id);
    }
    return id;
  }

  /** Asks the server who it is, and keeps it as the server to sign in to. Throws the reason in the viewer's words. */
  async #find(server: string): Promise<void> {
    this.finding = true;
    this.problem = '';
    try {
      const deviceId = await this.#deviceId();
      let info;
      try {
        info = await connect({ server, deviceId }, null).info();
      } catch (e) {
        // `asked` stays: a server that was off, or whose certificate the viewer is yet to accept, is tried at the next start.
        log.warn('info:', String((e as Error)?.message ?? e));
        throw new Error(t('error.unreachable'));
      }
      if (!info?.Id) {
        await storage.remove('asked');
        throw new Error(t('error.not_jellyfin'));
      }
      this.#epoch++;
      // The token is one server's, and is not shown to another.
      if (this.account && this.account.serverId !== info.Id) await this.#forgetToken();
      const same = this.account?.serverId === info.Id ? this.account : null;
      this.account = { server, serverId: info.Id, serverName: info.ServerName || '', version: info.Version, deviceId, userId: same?.userId, userName: same?.userName };
      await Promise.all([storage.set('account', this.account), storage.remove('asked')]);
    } finally {
      this.finding = false;
    }
  }

  /**
   * The first step: the address typed. Throws the reason in the viewer's words. When the player has to ask the
   * viewer, a yes starts the plugin again and this never answers (`load` goes on).
   */
  async connect(typed: string): Promise<void> {
    const server = serverAddress(typed);
    if (!server) throw new Error(t('error.address'));
    this.problem = '';
    this.typed = server;
    await storage.set('asked', server);
    let yes: boolean;
    try {
      yes = await requestOrigin(server);
    } catch (e) {
      await storage.remove('asked');
      log.warn('address:', String((e as Error)?.message ?? e));
      throw new Error(whyRefused(server));
    }
    if (!yes) {
      await storage.remove('asked');
      throw new Error(t('error.not_allowed'));
    }
    await this.#find(reachedAs(server) ?? server);
  }

  /** Back to the first step: another address. */
  async forgetServer(): Promise<void> {
    this.stopQuick();
    this.#epoch++;
    await this.#forgetToken();
    this.account = null;
    this.problem = '';
    await Promise.all([storage.remove('account'), storage.remove('asked')]);
  }

  /** The viewer took the address back, and gives it again: a yes starts the plugin again and this never answers; `false` is their no. */
  async allowAgain(): Promise<boolean> {
    return this.account ? requestOrigin(this.account.server) : false;
  }

  async #finish(answer: { AccessToken?: string; User?: { Id: string; Name?: string } } | null): Promise<void> {
    if (!answer?.AccessToken || !answer.User || !this.account) throw new Error(t('error.signin'));
    this.account = { ...this.account, userId: answer.User.Id, userName: answer.User.Name || '' };
    this.token = answer.AccessToken;
    this.problem = '';
    // Both asked for at once, so that a sign-out right after this comes after both.
    await Promise.all([secrets.set('token', answer.AccessToken), storage.set('account', this.account)]);
  }

  /** By name and password. Throws the reason in the viewer's words. The password is never kept. */
  async signIn(name: unknown, password: unknown): Promise<void> {
    const username = String(name ?? '').trim();
    if (!username) throw new Error(t('error.username'));
    if (!this.account) throw new Error(t('error.address'));
    const mine = ++this.#epoch;
    let answer;
    try {
      answer = await connect(this.account, null).login(username, String(password ?? ''));
    } catch (e) {
      throw new Error(e instanceof Unauthorized ? t('error.credentials') : t('error.unreachable'));
    }
    // They went to another server while this one answered.
    if (mine !== this.#epoch) return;
    await this.#finish(answer);
  }

  /** Quick Connect: `quick.code` is shown until the viewer enters it elsewhere, or five minutes pass. Throws when the server has it off. */
  async startQuick(): Promise<void> {
    if (!this.account) throw new Error(t('error.address'));
    const server = connect(this.account, null);
    let started: { Secret?: string; Code?: string } | null = null;
    try {
      if ((await server.quickConnectEnabled()) === true) started = await server.quickConnectStart();
    } catch (e) {
      log.warn('quick connect:', String((e as Error)?.message ?? e));
    }
    if (!started?.Secret || !started.Code) throw new Error(t('error.quick_off'));
    const secret = started.Secret;
    this.stopQuick();
    const mine = ++this.#epoch;
    const until = Date.now() + QUICK_MS;
    this.quick = { code: started.Code };
    let asking = false;
    this.#quickTimer = setInterval(async () => {
      if (mine !== this.#epoch || Date.now() > until) return this.stopQuick();
      if (asking) return;
      asking = true;
      try {
        const state = await server.quickConnectState(secret);
        if (mine !== this.#epoch || !state?.Authenticated) return;
        this.stopQuick();
        try {
          await this.#finish(await server.quickConnectFinish(secret));
        } catch (e) {
          // The code is gone from the screen: say why nobody is signed in.
          this.problem = t('error.signin');
          throw e;
        }
      } catch (e) {
        log.warn('quick connect:', String((e as Error)?.message ?? e));
      } finally {
        asking = false;
      }
    }, QUICK_EVERY_MS);
  }

  stopQuick(): void {
    if (this.#quickTimer) clearInterval(this.#quickTimer);
    this.#quickTimer = undefined;
    this.quick = null;
  }

  async #forgetToken(): Promise<void> {
    this.token = '';
    await secrets.remove('token').catch(() => {});
  }

  /** Signed out, by the viewer or by the server: the server stays for the next sign-in. */
  async signOut({ tellServer = true } = {}): Promise<void> {
    this.stopQuick();
    const api = this.api;
    const was = this.signedIn;
    this.#epoch++;
    if (this.account) {
      const { userId: _, userName: __, ...server } = this.account;
      this.account = server;
      await storage.set('account', server);
    }
    this.token = '';
    if (tellServer && api && was) await api.logout().catch(() => {});
    await this.#forgetToken();
  }

  /**
   * A question to the server. A sign-in it no longer accepts ends the sign-in, and says so on the sign-in page;
   * everything else is thrown on as it came.
   */
  async ask<T>(work: (api: Api) => Promise<T>): Promise<T> {
    const api = this.api;
    if (!api || !this.signedIn) throw new Unauthorized();
    try {
      return await work(api);
    } catch (e) {
      if (e instanceof Unauthorized && api === this.api) {
        await this.signOut({ tellServer: false });
        this.problem = t('error.expired');
      }
      throw e;
    }
  }

  /** What the server knows of the viewer changed, of these items when it is known which: pages that show it ask again. */
  touch(...ids: (string | undefined)[]): void {
    this.revision++;
    for (const id of ids) if (id) this.#moved.push({ id, at: this.revision });
    this.#moved = this.#moved.slice(-MOVED);
  }

  /** The items the server knows something new of since a revision: a film that ended, a mark that was set. */
  movedSince(revision: number): string[] {
    return [...new Set(this.#moved.filter((m) => m.at > revision).map((m) => m.id))];
  }

  /**
   * Before the server is asked again at the viewer's press. A name that leads to another address of their network than
   * the one they allowed (the router gave the server a new one) is refused by the player as a server that is off is:
   * it looks the name up here and asks the viewer about the new address. A yes starts the plugin again. Nothing is
   * asked while the name leads where it did, and an address in digits leads nowhere else.
   */
  async lookAgain(): Promise<void> {
    const server = this.account?.server;
    if (!server || isDigits(server)) return;
    await requestOrigin(server).catch((e) => log.warn('address:', String((e as Error)?.message ?? e)));
  }
}

export const jf = new Session();
