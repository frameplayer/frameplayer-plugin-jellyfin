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

  load = async (): Promise<void> => {
    const mine = ++this.#asked;
    const revision = jf.revision;
    this.loading = true;
    this.failed = false;
    try {
      const answer = await this.#ask();
      // Kept even when the page is gone by now: it is what the viewer comes back to.
      this.#memo[this.#key] = answer;
      this.#memo[`${this.#key}:revision`] = revision;
      if (mine === this.#asked) this.data = answer;
    } catch {
      if (mine === this.#asked) this.failed = true;
    } finally {
      if (mine === this.#asked) this.loading = false;
    }
  };

  /**
   * Call as the page is set up: asks when nothing is kept, shows the place busy meanwhile, and with `follow` asks
   * again whenever `jf.revision` has moved since the answer.
   */
  attach(place: PageProps['place'], follow = true): void {
    $effect(() => {
      if (follow) void jf.revision;
      untrack(() => {
        if (this.data === null || (follow && this.#memo[`${this.#key}:revision`] !== jf.revision)) void this.load();
      });
    });
    $effect(() => {
      place.busy(this.loading);
      return () => place.busy(false);
    });
  }
}
