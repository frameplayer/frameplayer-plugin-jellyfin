# For an agent

This is a plugin for Frame Player 2, made with `@frameplayer/plugin`. Before changing anything, read
`node_modules/@frameplayer/plugin/AGENTS.md`: what you may and may not do on the author's behalf, and where the
documentation is. Run commands with Bun: `bun run dev`, `bun run check`, `bunx fp-plugin validate`.

## This plugin

- `bun test` runs the plugin against a pretend Jellyfin (`tests/fake-jellyfin.ts`); keep it green and add a test with
  every change of behaviour. The `*.live.test.ts` files need a real server: `dev/jellyfin-up.sh`, then the command in
  the README.
- What the server really answers is in its own OpenAPI (`<server>/api-docs/openapi.json`): check an endpoint there
  before using it, and say in `src/jellyfin/api.ts` when older servers differ.
- The token goes in the `Authorization` header only: never into an address, the log or `storage`.
- A page keeps what it has read in its `memo` (`src/state/nav.svelte.ts`), so that the way back draws at once.
