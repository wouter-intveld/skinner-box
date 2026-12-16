# Skinner Box: agent guide

Static Svelte 5 + TypeScript app (Vite, Bun) that ranks WoW Forever farming zones by gold per hour. Scripts are in `package.json`; data sources and scoring rules are in `README.md`.

## How data flows

1. `scripts/build-data.ts` turns cmangos classic-db, pfQuest, forever-db, AzerothAngler and Blizzard tables from wago.tools (some committed in `data/sources/`) into `public/data/world.json` and one `public/data/spawns/<zone>.json` with map positions per zone at build time. `scripts/sources/` has one adapter per upstream that downloads it, checks it and returns typed records. `scripts/world/` builds the world from those records without network or disk; `scripts/world/forever.ts` blends forever-db's kill counts and AzerothAngler's catch counts into the classic-db rates.
2. The browser loads `world.json` once, a zone's spawn file when its map needs it (`src/lib/spawns.svelte.ts`), and live prices from tk.gg per auction house.
3. `src/lib/scoring.ts` and `src/lib/target.ts` combine both. Components only render what these modules return.

## Rules

### Code, tests and commits

- Use Bun for everything (`bun install`, `bun test`, `bun run <script>`); there is no npm or Node setup.
- Keep logic in plain `src/lib/*.ts` modules. Tests live in `tests/`, never beside the code: `tests/lib/` covers `src/lib/`, and `tests/sources/` and `tests/world/` cover the folders of that name in `scripts/`. Shared test data is in `tests/fixtures.ts`. Tests build a small synthetic world, not the real `world.json`.
- Reactive `*.svelte.ts` modules get tests too: `bunfig.toml` preloads `tests/svelte-preload.ts`, which compiles their runes. Drive async behaviour with fetches the test answers explicitly, not with sleeps (see `market.test.ts`).
- Commits follow Conventional Commits with the scopes in use: `app`, `data`, `prices`, `docker`.

### Game data build

- `world.json` is generated and gitignored. Change its shape in `scripts/world/` and the shared types in `src/lib/world.ts` together, then run `bun run data`. `predev` and `prebuild` regenerate the data when it is missing or when the build's code or `data/sources/*.csv` changed (hash in `.cache/world-inputs.sha256`). Build code in `scripts/sources/` and `scripts/world/` counts as an input by itself; add anything the build imports from elsewhere to `INPUTS` in `scripts/build-data.ts` and to the data layer of the `Dockerfile`.
- Put a new data source in its own adapter in `scripts/sources/`, and test `scripts/world/` with small typed sources, as `build.test.ts` does.
- `bun run data` reuses downloads in `$TMPDIR/skinner-box` forever. Delete that directory to fetch fresh sources.
- The build checks upstream data before using it: forever-db and AzerothAngler through the parsers in their adapters, SQL and CSV tables through the columns each read names. It stops when an output count falls below `FLOORS` in `scripts/world/floors.ts`. Read a new upstream field through these checks. Lower a floor only when a source legitimately shrank, never to get a build through.
- Commit only the game data already in `data/sources/`. Everything else is downloaded at build time, because Blizzard content may only be used non-commercially (see `README.md`).

### Maps and spawns

- Map coordinates are percentages of the zone map image. Every zone uses Wowhead's `classicplus` (Forever) map. Forever redrew a few zones in another frame, so the build moves pfQuest's Classic positions with `reframed` from `scripts/sources/wago.ts`; move positions of any other Classic source the same way. Images and links come from Wowhead (`src/lib/urls.ts`), with item, NPC and object links on `/forever/`.
- Herb and ore nodes carry a third value in `zones`: how many appear per hour, from classic-db's pools and spawn groups (`scripts/sources/objectSpawns.ts`). Weigh and cap nodes by that number, never by their spots, since few spots are up at once. The pools' 300-second timer is a placeholder; do not use it as a respawn time.

### Prices and scoring

- Read tk.gg fields by name through the response's `f` array, as `toPriceBook` does, never by position. All prices and coin are in copper.
- A tk.gg market key such as `eu-2-111` names one faction house; the `grp` field is the ruleset. Houses of one world are merged by `toPriceBook`.
- tk.gg asks for at most one poll per market per hour, or a fetch when its WebSocket (`src/lib/live.ts`) announces a new snapshot. Keep `CACHE_MS` in `src/lib/prices.ts` at an hour or more, and ask for each announced snapshot once (`#asked` in `src/lib/market.svelte.ts`).
- The Cache API exists only in secure contexts. `fetchJson` falls back to a plain fetch when the Cache API is missing or fails, so the app still works over plain HTTP on a LAN address. Keep that path working.
- TradeSkillMaster's averages (`src/lib/tsm.ts`) come through `/tsm/{region}.csv`, proxied in both `nginx.conf` and `vite.config.ts`, and written as static files for the public site by `scripts/build-tsm.ts`; change the three together. Its terms require the footer credit and at most one download per update, so keep the nginx cache and the dated download of `build-tsm.ts`. `withAverages` joins them to the price book, and only `auctionSale` in `src/lib/scoring.ts` values items with them: listed items without sales in the last 24h. Keep them away from items that sold here, whose own sales say more about today.
- When a change alters how value is scored, update the "Scoring" section of `README.md` in the same change.

### Saved data

- Saved preferences live in `localStorage` under `settings` (`src/lib/settings.svelte.ts`) and are read through `parsePrefs` (`src/lib/prefs.ts`). Give every new field a default and a validity check there, the way `parsePrefs` migrates the old numeric target. Control ranges live in `LIMITS` in the same file.
- Saved farms live in their own `localStorage` key, `farmFavorites`, as `{version:3,views:string[]}` with canonical farm queries, newest first (`src/lib/favorites.ts`, `favorites.svelte.ts`). Version 2 may hold frequent rankings (`rank=frequent`), version 3 skinning farms (`kind=skin`). Read versions 1 to 3, and write only version 3. Raise the version whenever a new farm query appears that an older app would drop. Never put them in the `settings` blob. Never overwrite a list with a newer `version`. Never migrate an older list on load, on opening a favorite or on a storage event. Only an explicit save or removal that still changes the stored list writes; opening a favorite goes through `nav.go` and writes nothing.

### Hosting

- The public site (`wrangler.jsonc`, `.github/workflows/deploy.yml`) deploys on every push to `main`. Never change its address: saved farms and preferences belong to it. Keep the license credits in the footer of `src/App.svelte`, since the site distributes the generated data.
- The Docker image (`Dockerfile`, `nginx.conf`) builds the data and serves `dist/` with nginx. Keep `gzip_proxied any`: the app usually runs behind a reverse proxy, and `world.json` is about 4 MB uncompressed.

## Verify

- Every change: `bun run check` reports 0 errors and 0 warnings, and `bun test` passes.
- UI changes: run `bun run dev`, open the changed view in a browser and look at it, including tooltips and the target farm view when they are affected.
- Data script changes: run `bun run data` and spot-check one known item, mob or zone in the new `world.json`.
- Docker changes: `docker compose up -d --build`, then load the app and `/data/world.json` through the published port.

Done when every rule above that the change touches holds, and the matching checks have passed.
