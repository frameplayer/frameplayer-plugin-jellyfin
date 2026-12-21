// One answer of the server that a page draws and keeps: shown at once when the viewer comes back, asked again when
// what the server knows of the viewer moved, the new answer taking the old one's place with nothing in between.

import { untrack } from 'svelte';
import type { Memo, PageProps } from '../state/nav.svelte';
import { jf } from '../state/session.svelte';

export class Kept<T> {
  /** The last answer; null until the first one. */
  data = $state.raw<T | null>(null);
  loading = $state(false);
  /** The last question was not answered. With `data` the page stays as it was. */
  failed = $state(false);
  /** Each question has a number: an answer that is not the last one's is nobody's. */
  #asked = 0;
  #memo: Memo;
  #key: string;
  #ask: () => Promise<T>;

  /** `key` is where the answer lies in `memo`; the revision it was asked at lies beside it. */
  constructor(memo: Memo, key: string, ask: () => Promise<T>) {
    this.#memo = memo;
    this.#key = key;
    this.#ask = ask;
    this.data = memo[key] ?? null;
  }

  load = (): Promise<void> => this.#run(false);

  /** Asked again without a sign of it: what is shown stays, and the answer takes its place when it comes. */
  refresh = (): Promise<void> => this.#run(true);

  /** "Try again", from the viewer's press: the server's name is looked up again first, see `lookAgain`. */
  again = async (): Promise<void> => {
    this.loading = true;
    this.failed = false;
    await jf.lookAgain();
    return this.load();
  };

  #run = async (quiet: boolean): Promise<void> => {
    const mine = ++this.#asked;
    // The page's keep outlives this instance, and another instance of the page may ask meanwhile: the keep takes the
    // newest question's answer, not the last to arrive.
    const ticketKey = `${this.#key}:ticket`;
    const ticket = ((this.#memo[ticketKey] as number | undefined) ?? 0) + 1;
    this.#memo[ticketKey] = ticket;
    const revision = jf.revision;
    if (!quiet) {
      this.loading = true;
      this.failed = false;
    }
    try {
      const answer = await this.#ask();
      // Kept even when the page is gone by now: it is what the viewer comes back to.
      if (this.#memo[ticketKey] === ticket) {
        this.#memo[this.#key] = answer;
        this.#memo[`${this.#key}:revision`] = revision;
      }
      if (mine === this.#asked) this.data = answer;
    } catch {
      if (mine === this.#asked && !quiet) this.failed = true;
    } finally {
      if (mine === this.#asked) this.loading = false;
    }
  };

  /**
   * Call as the page is set up: asks when nothing is kept, shows the place busy meanwhile, and with `follow` asks
   * again whenever `jf.revision` has moved since the answer. With `again` a page drawn from what was kept is asked
   * again quietly as well: what changed on the server meanwhile (another device's progress, a new film) comes in.
   */
  attach(place: PageProps['place'], follow = true, again = false): void {
    let first = true;
    $effect(() => {
      if (follow) void jf.revision;
      untrack(() => {
        if (this.data === null || (follow && this.#memo[`${this.#key}:revision`] !== jf.revision)) void this.load();
        else if (again && first) void this.refresh();
        first = false;
      });
    });
    $effect(() => {
      place.busy(this.loading);
      return () => place.busy(false);
    });
  }
}
