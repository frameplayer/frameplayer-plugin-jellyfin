// Where the viewer is in the section: the pages gone to from its first one, the last on screen.

/** What the card that opened a page already showed of it: drawn while the page is asked for, so the page does not shrink to a spinner. */
export interface Seen {
  title: string;
  image?: string;
}

/** A page gone to. `item` is whatever a card opens: the page asks what it is and draws a title, a series, a collection or a folder. */
export type Page =
  | { kind: 'item'; id: string; seen?: Seen }
  | { kind: 'library'; id: string; name: string; collectionType?: string; newest?: boolean }
  | { kind: 'person'; id: string; name: string };

/**
 * What a page keeps for when the viewer comes back to it: its list as far as it was read, its filters, its tab.
 * A page is drawn anew each time it is shown, and the player brings the viewer back to the card they opened only
 * when the cards are there at once, so a page reads this as it is set up and writes to it as it goes:
 *
 *   let items = $state.raw<Item[]>(memo.items ?? []);
 *   $effect(() => { memo.items = items; });
 */
export type Memo = Record<string, any>;

export interface Entry {
  page: Page;
  memo: Memo;
}

export class Nav {
  #stack = $state.raw<Entry[]>([]);
  /** What the section's first page keeps (its tabs, their lists), as an entry's `memo` is for a page gone to. */
  root: Memo = {};

  /** The page on screen; null for the section's first one. */
  get top(): Entry | null {
    return this.#stack.at(-1) ?? null;
  }

  get depth(): number {
    return this.#stack.length;
  }

  go(page: Page): void {
    this.#stack = [...this.#stack, { page, memo: {} }];
  }

  /** The page before this one. */
  back = (): void => {
    this.#stack = this.#stack.slice(0, -1);
  };

  /** Back to the first page with nothing kept: another server, another user, another search. */
  reset(): void {
    this.#stack = [];
    this.root = {};
  }
}

/** What every page is given. */
export interface PageProps {
  /** The place the section is drawn in: `place.title(text)`, `place.busy(on)`. */
  place: { title(text: string): void; busy(on: boolean): void };
  nav: Nav;
  /** This page's own keep. */
  memo: Memo;
}
