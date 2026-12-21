// Small pure helpers: times as Jellyfin counts them, addresses as a viewer types them.

/** Jellyfin counts time in ticks of 100 ns. */
export const TICKS_PER_SECOND = 10_000_000;

export const toSeconds = (ticks: unknown): number => (typeof ticks === 'number' && ticks > 0 ? ticks / TICKS_PER_SECOND : 0);
export const toTicks = (seconds: unknown): number => Math.max(0, Math.round((Number(seconds) || 0) * TICKS_PER_SECOND));

/** Jellyfin's own port for http: what a server at home listens on unless it was set otherwise. */
export const JELLYFIN_PORT = 8096;

/**
 * A server's address as typed, made whole: a scheme where there is none, a port where an http one has none, no
 * slash at the end. Without a scheme, digits, a bare name or one with a port is taken for a server at home (http),
 * a public name without a port, or anything at 443 or 8920, for one behind HTTPS. An http address without a port
 * is Jellyfin's own, 8096; an https one without a port stays at 443, where a server behind a proxy is. A path is
 * kept (`/jellyfin`), less the web client's own pages (`/web/…`), which is what a browser's address ends with.
 * Null for what is no address.
 */
export function serverAddress(typed: unknown): string | null {
  let text = String(typed ?? '').trim();
  if (!text) return null;
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(text)) {
    const host = text.split('/')[0];
    // The ports of https, the usual one and Jellyfin's own, say so themselves.
    const secure = /:(443|8920)$/.test(host);
    const home = /:\d+$/.test(host) || /^\d{1,3}(\.\d{1,3}){3}$/.test(host) || /^\[.*\]/.test(host) || !host.includes('.') || /\.(local|lan|home|internal)$/i.test(host);
    text = (home && !secure ? 'http://' : 'https://') + text;
  }
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return null;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
  if (!url.hostname || url.username || url.password) return null;
  // The port as typed, `:80` included: the URL parser drops a scheme's usual port, so it is read from the text.
  const typedPort = /^[a-z][a-z0-9+.-]*:\/\/(?:\[[^\]]*\]|[^/:?#]*):(\d+)/i.test(text);
  if (url.protocol === 'http:' && !typedPort) url.port = String(JELLYFIN_PORT);
  // An address copied from the browser: the server is what stands before its web client's pages.
  return (url.origin + url.pathname.replace(/\/web(\/.*)?$/i, '')).replace(/\/+$/, '');
}

/**
 * Whether an address names its server by a name only the home network answers for: a bare name (`nas`) or one of
 * `.local`, `.lan`, `.home`, `.internal`, `.home.arpa`. The player refuses one it does not find on this network (its
 * `docs/player.md`, "A server at home"), and its refusal carries no reason to read but its words, which are not
 * ours to parse: the address's own shape says which refusal it was.
 */
export function isHomeName(address: string): boolean {
  let host: string;
  try {
    host = new URL(address).hostname.replace(/\.$/, '').toLowerCase();
  } catch {
    return false;
  }
  if (!host || host === 'localhost' || isDigits(address)) return false;
  return !host.includes('.') || /\.(local|lan|home|internal|home\.arpa)$/.test(host);
}

/** Whether an address names its server in digits, which lead to one machine and nowhere else. */
export function isDigits(address: string): boolean {
  try {
    return /^(\[.*\]|\d{1,3}(\.\d{1,3}){3})$/.test(new URL(address).hostname);
  } catch {
    return false;
  }
}

/** The origin of an address, '' for what is none. `app.origins` always name their port; this compares them. */
export function originOf(address: string | undefined | null): string {
  try {
    return new URL(String(address)).origin;
  } catch {
    return '';
  }
}

export type QueryValue = string | number | boolean | readonly (string | number)[] | undefined | null;

/** A query string from the values that are set. A list is joined with commas, as Jellyfin reads one. */
export function query(params: Record<string, QueryValue>): string {
  const parts: string[] = [];
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === '') continue;
    if (Array.isArray(value) && !value.length) continue;
    parts.push(`${encodeURIComponent(key)}=${encodeURIComponent(Array.isArray(value) ? value.join(',') : String(value))}`);
  }
  return parts.length ? `?${parts.join('&')}` : '';
}

/** A random id for this installation of the plugin: what the server lists the device under. */
export function newDeviceId(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

/** A text no longer than a tag takes, cut at a word with an ellipsis; undefined for none. */
export function cut(text: string | undefined | null, most: number): string | undefined {
  if (!text) return undefined;
  if (text.length <= most) return text;
  const part = text.slice(0, most - 1);
  const at = part.lastIndexOf(' ');
  return `${(at > most * 0.8 ? part.slice(0, at) : part).trimEnd()}…`;
}

/** "1:02:03", "2:03": a place in a film. */
export function clock(seconds: number): string {
  const s = Math.floor(seconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const pad = (n: number) => String(n).padStart(2, '0');
  return h ? `${h}:${pad(m)}:${pad(s % 60)}` : `${m}:${pad(s % 60)}`;
}

/**
 * Whether the player is at least `2.0.0-beta.<beta>`: what it leaves out when it is older is then said another way.
 * A version that is not one of those betas is a later player.
 */
export function playerSince(version: string | undefined, beta: number): boolean {
  const older = /^2\.0\.0-beta\.(\d+)$/.exec(version ?? '');
  return !older || Number(older[1]) >= beta;
}
