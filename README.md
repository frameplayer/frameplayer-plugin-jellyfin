<p align="center">
  <img src="icon.png" width="88" height="88" alt="">
</p>

<h1 align="center">Jellyfin for Frame Player 2</h1>

<p align="center">
  Your own Jellyfin server inside <a href="https://frameplayer.app/v2">Frame Player 2</a>,<br>
  with no browser in between.
</p>

<p align="center">
  <a href="https://github.com/frameplayer/frameplayer-plugin-jellyfin/releases/latest"><img src="https://img.shields.io/github/v/release/frameplayer/frameplayer-plugin-jellyfin?label=release&color=aa5cc3" alt="Latest release"></a>
  <a href="https://frameplayer.app/plugins/frameplayer.jellyfin"><img src="https://img.shields.io/badge/Frame%20Player%202-in%20the%20catalog-aa5cc3" alt="In the Frame Player 2 catalog"></a>
  <img src="https://img.shields.io/badge/languages-EN%20%C2%B7%20RU%20%C2%B7%20%E4%B8%AD%E6%96%87-aa5cc3" alt="In English, Russian and Chinese">
  <a href="LICENSE"><img src="https://img.shields.io/github/license/frameplayer/frameplayer-plugin-jellyfin?color=aa5cc3" alt="License: MIT"></a>
</p>

<p align="center">
  <a href="https://frameplayer.app/plugins/frameplayer.jellyfin/install"><b>Install</b></a> ·
  <a href="https://frameplayer.app/plugins/frameplayer.jellyfin">In the catalog</a> ·
  <a href="https://frameplayer.app/v2">Frame Player 2</a> ·
  <a href="https://github.com/frameplayer/frameplayer-plugin-jellyfin/releases/latest">Releases</a>
</p>

<p align="center">
  <img src="docs/title.jpg" width="820"
       alt="A film's page: ratings, description, Resume, and the choice of soundtrack and subtitles">
</p>

<p align="center">
  <a href="docs/home.jpg"><img src="docs/home.jpg" width="32%"
     alt="Home: what you have begun, what is next up, your libraries"></a>
  <a href="docs/library.jpg"><img src="docs/library.jpg" width="32%"
     alt="A library as a grid, with sorting, a genre, unwatched and favorites"></a>
  <a href="docs/series.jpg"><img src="docs/series.jpg" width="32%"
     alt="A series: the next episode, its seasons and episodes"></a>
</p>

<p align="center">
  <sub>A film's page, Home, a library and a series. Press a picture for its full size.</sub>
</p>

Made with `@frameplayer/plugin`. Unofficial: not affiliated with the Jellyfin project, nor endorsed by it. The Jellyfin
name and logo are used [with the team's permission](https://github.com/jellyfin/jellyfin-meta/discussions/173#discussioncomment-20569090).

## Installing

- **From the catalog:** open [the plugin's install page](https://frameplayer.app/plugins/frameplayer.jellyfin/install):
  it opens Frame Player 2 with the question whether to install, and offers the player itself to those who do not have
  it yet. [The plugin's page](https://frameplayer.app/plugins/frameplayer.jellyfin) in the catalog says what it is.

- **From a file:** take `frameplayer.jellyfin-<version>.fpplugin` from [the latest release](../../releases/latest) and
  open it (or drop it on the player, or Settings → Plugins → Install a plugin).

Either way the player asks before it installs anything: choose **Install and switch on** (from 2.0.0-beta.107; in
earlier builds a new plugin starts switched off, and its switch is in Settings → Plugins). Then press the plugin's
button on the player's start screen and give your server's address, in digits or by its name on your network
(`http://nas:8096`, from 2.0.0-beta.118). It needs Frame Player 2; pages look as above from
2.0.0-beta.110 on, and are plainer in earlier builds.

## What a viewer gets

- **Sign in** with the server's address, then a user name and password or Quick Connect, whose code can be
  entered on the server's own page in the browser, opened from the plugin (a player that opens `https` pages alone gives
  the address of an `http` server to open by hand). The token is kept in the system's keychain; the password is never
  kept.
- **Home**: Continue watching and Next up, then the libraries, each a way into a grid with sorting, a genre,
  "unwatched" and "favorites", remembered per library, then the latest of each. **Favorites**. **Search**, with people.
- **A title's page**: versions, soundtracks and subtitles to choose, Resume or From the beginning, mark as watched,
  favorites, the cast (each a way to who they are, as the server knows them, and everything they are in), More like
  this. **A series**: the next episode, its
  seasons and episodes. **Collections**.
- **A card's menu** (“…” on it, or a right click; from 2.0.0-beta.119): mark a film, an episode or a whole series as
  watched or unwatched, and put it among the favorites or take it out, without opening its page.
- **Playing**: the file as it is whenever the player decodes it (the player's own list of codecs is told to the
  server); a converted stream under the limit set in the plugin's settings. Subtitle files beside the film, chapters,
  the opening and the credits where the server knows them (Skip), and where it does not, the ones other viewers marked
  in AniSkip and IntroDB, found by the title's numbers in the public catalogs (from 2.0.0-beta.111; the player looks on
  the viewer's computer and sends the numbers nowhere), the whole series as the queue (Next, Previous, the
  next episode by itself), a film's versions in the player's audio menu, and in a converted stream its soundtracks too.
- **Progress** goes to the server while a film plays, so every device goes on from the same place; a film in the
  player's history is asked of the server again, never kept by its address.
- **Watching together** (from 2.0.0-beta.116): once you agree to show the room this plugin's films, the others who have
  an account on the same server can open the film with their own copy of the plugin. The room is given the film's title
  and length, its id and the server's id; never the server's address, your account or the token.

Tested on Jellyfin 12.4. Servers before 10.9 are asked by their own, older paths, which is covered only against
the pretend server; the opening and credits need 10.10 or later with a server plugin that finds them.

## What it can reach

Only the address the viewer gives and allows (`userHosts`); `plugin.json` names no host. Permissions: `net`, `storage`,
`secrets` (the token), `player.open`, `playback` (the reports to the server), `toast`, `browser` (the server's page for a
Quick Connect code).

## Working on it

```bash
bun install
bun run dev       # builds at every change; the player loads each build with Settings → Plugins → Developer mode on
bun run check     # the types
bun test          # the plugin against a pretend server (tests/fake-jellyfin.ts): no network
bun run pack      # the .fpplugin a viewer installs, and its hash
```

Bun 1.4 or later (`.prototools` pins it for proto).

### A real server to try it on

```bash
dev/jellyfin-up.sh          # Docker and ffmpeg: http://127.0.0.1:8096, user "demo", password "demo"
JELLYFIN_URL=http://127.0.0.1:8096 JELLYFIN_USER=demo JELLYFIN_PASS=demo bun test   # the *.live tests too
dev/jellyfin-up.sh down     # stop it and delete what it kept
```

The library is generated: test patterns named after public-domain titles, so the server finds real posters, casts
and descriptions for them. The live tests read the library and write the account's play state: give them a server
made for it.

## Layout

| Path | What lives there |
|---|---|
| `plugin.json`, `locales/` | The manifest and the plugin's words (English, Russian, Chinese) |
| `src/plugin.ts` | The plugin: its section and search, its settings, `open` and `playback` |
| `src/jellyfin/` | The server: one function per request (`api.ts`), what the player decodes in the server's terms (`profile.ts`) |
| `src/lib/` | Pure: an item as a card and as a page (`items.ts`), the film the player is handed (`film.ts`), its numbers in the public catalogs (`ids.ts`) |
| `src/state/` | The session and sign-in, what the pages ask, playing and its reports, what the viewer set, where they are |
| `src/sections/library.svelte` | The section's root: the tabs and the pages gone to |
| `src/pages/`, `src/components/` | The pages |
| `tests/` | `*.test.ts` against the pretend server, `*.live.test.ts` against a real one |

The documentation of the kit: https://frameplayer.app/plugins/docs

## Licence

[MIT](LICENSE), except the Jellyfin logo from [jellyfin-ux](https://github.com/jellyfin/jellyfin-ux): `icon.png` (scaled
down) and the `glyph` in `plugin.json` (redrawn as an outline), © the Jellyfin contributors,
[CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/).

The films in the pictures above do not exist: their names, posters and descriptions were made for
these pictures.
