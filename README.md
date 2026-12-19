# Jellyfin Client for Frame Player 2

A plugin for [Frame Player 2](https://frameplayer.app): your own Jellyfin server inside the player, with no browser in
between. Made with `@frameplayer/plugin`. Unofficial: not affiliated with the Jellyfin project, nor endorsed by it.

![A film's page: ratings, description, Resume, and the choice of soundtrack and subtitles](docs/title.jpg)

![Home: what you have begun, what is next up, the latest of each library](docs/home.jpg)

![A library as a grid, with sorting, a genre, "unwatched" and "favorites"](docs/library.jpg)

## Installing

- **From the catalog:** open [the plugin's install page](https://frameplayer.app/plugins/frameplayer.jellyfin/install):
  it opens Frame Player 2 with the question whether to install, and offers the player itself to those who do not have
  it yet. [The plugin's page](https://frameplayer.app/plugins/frameplayer.jellyfin) in the catalog says what it is.

- **From a file:** take `frameplayer.jellyfin-<version>.fpplugin` from [the latest release](../../releases/latest) and
  open it (or drop it on the player, or Settings → Plugins → Install a plugin).

Either way the player asks before it installs anything: choose **Install and switch on** (from 2.0.0-beta.107; in
earlier builds a new plugin starts switched off, and its switch is in Settings → Plugins). Then press the plugin's
button on the player's start screen and give your server's address. It needs Frame Player 2; pages look as above from
2.0.0-beta.107 on, and are plainer in earlier builds.

## What a viewer gets

- **Sign in** with the server's address, then a user name and password or Quick Connect. The token is kept in the
  system's keychain; the password is never kept.
- **Home**: Continue watching, Next up, the latest of each library. **Libraries**: each as a grid with sorting, a
  genre, "unwatched" and "favorites", remembered per library. **Favorites**. **Search**, with people.
- **A title's page**: versions, soundtracks and subtitles to choose, Resume or From the beginning, mark as watched,
  favorites, the cast (each a way to everything they are in), More like this. **A series**: the next episode, its
  seasons and episodes. **Collections**.
- **Playing**: the file as it is whenever the player decodes it (the player's own list of codecs is told to the
  server); a converted stream under the limit set in the plugin's settings. Subtitle files beside the film, chapters,
  the opening and the credits where the server knows them (Skip), the whole series as the queue (Next, Previous, the
  next episode by itself), a film's versions in the player's audio menu, and in a converted stream its soundtracks too.
- **Progress** goes to the server while a film plays, so every device goes on from the same place; a film in the
  player's history is asked of the server again, never kept by its address.

Tested on Jellyfin 12.4. Servers before 10.9 are asked by their own, older paths, which is covered only against
the pretend server; the opening and credits need 10.10 or later with a server plugin that finds them.

## What it can reach

Only the address the viewer gives and allows (`userHosts`); `plugin.json` names no host. Permissions: `net`, `storage`,
`secrets` (the token), `player.open`, `playback` (the reports to the server), `toast`.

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
| `src/lib/` | Pure: an item as a card and as a page (`items.ts`), the film the player is handed (`film.ts`) |
| `src/state/` | The session and sign-in, what the pages ask, playing and its reports, what the viewer set, where they are |
| `src/sections/library.svelte` | The section's root: the tabs and the pages gone to |
| `src/pages/`, `src/components/` | The pages |
| `tests/` | `*.test.ts` against the pretend server, `*.live.test.ts` against a real one |

The documentation of the kit: https://frameplayer.app/plugins/docs

## Licence

[MIT](LICENSE). The films in the pictures above do not exist: their names, posters and descriptions were made for
these pictures.
