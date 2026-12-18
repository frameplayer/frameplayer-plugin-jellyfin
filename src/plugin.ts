// Jellyfin for Frame Player 2: the section and its search, the settings, a film chosen again in the player's
// history or its queue, and what the server is told about what is watched.

import { definePlugin } from '@frameplayer/plugin';
import Settings from './pages/Settings.svelte';
import Library from './sections/library.svelte';
import { playback, reopen } from './state/playing';
import { prefs } from './state/prefs.svelte';
import { jf } from './state/session.svelte';

export default definePlugin({
  sections: { library: Library },
  search: Library,
  settings: Settings,
  // Only what is kept is read here: the first screen waits for it. The server is asked by the pages.
  start: async () => {
    await Promise.all([jf.load(), prefs.load()]);
  },
  open: reopen,
  playback,
});
