// What the viewer set for the plugin itself, kept on this computer.

import { storage } from '@frameplayer/plugin';
import type { SortBy } from '../jellyfin/api';

/** How much a stream may weigh, in bits a second; 0 for the file as it is. */
export const QUALITIES = [0, 40_000_000, 20_000_000, 10_000_000, 6_000_000, 3_000_000, 1_500_000] as const;

/** How one library is shown: kept by the library's id. */
export interface LibraryView {
  sortBy: SortBy;
  descending: boolean;
  unplayed: boolean;
  favorite: boolean;
  /** A genre by its name; '' for all. */
  genre: string;
}

export const DEFAULT_VIEW: LibraryView = { sortBy: 'SortName', descending: false, unplayed: false, favorite: false, genre: '' };

interface Kept {
  quality: number;
  /** The tab the section opens on. */
  tab: string;
  views: Record<string, Partial<LibraryView>>;
}

class Prefs {
  /** The most a stream may weigh; over it the server converts the film. One of `QUALITIES`. */
  quality = $state(0);
  tab = $state('home');
  #views: Record<string, Partial<LibraryView>> = {};

  async load(): Promise<void> {
    const kept: Partial<Kept> = (await storage.get('prefs').catch(() => null)) ?? {};
    if ((QUALITIES as readonly number[]).includes(kept.quality as number)) this.quality = kept.quality as number;
    if (typeof kept.tab === 'string') this.tab = kept.tab;
    if (kept.views && typeof kept.views === 'object') this.#views = kept.views;
  }

  #save(): void {
    const kept: Kept = { quality: this.quality, tab: this.tab, views: this.#views };
    void storage.set('prefs', kept).catch(() => {});
  }

  setQuality(bits: number): void {
    this.quality = bits;
    this.#save();
  }

  setTab(tab: string): void {
    this.tab = tab;
    this.#save();
  }

  /** How a library was last shown. */
  view(libraryId: string): LibraryView {
    return { ...DEFAULT_VIEW, ...this.#views[libraryId] };
  }

  setView(libraryId: string, view: LibraryView): void {
    this.#views = { ...this.#views, [libraryId]: view };
    this.#save();
  }
}

export const prefs = new Prefs();
