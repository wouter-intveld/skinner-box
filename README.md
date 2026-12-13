# Skinner Box

A local web app that ranks WoW Forever zones by gold per hour, for mob farming, herbalism and mining. It combines live auction house prices with Classic loot and spawn data.

## Run with Docker

You only need Docker; Bun and Node are not required.

```sh
git clone https://github.com/wouter-intveld/skinner-box.git
cd skinner-box
docker compose up -d --build
```

Open http://localhost:8080. If port 8080 is taken, choose another one: `PORT=9000 docker compose up -d --build`.

Stop the app with `docker compose down`.

The image build downloads the game data and generates `world.json`, so it needs network access. Prices load live from tk.gg in the browser.

Over plain HTTP on another address than `localhost`, browsers do not offer the Cache API, so prices are fetched again on every load. Serve the app over HTTPS (for example behind a reverse proxy) to keep the 15-minute price cache.

## Develop

```sh
bun install
bun run dev
```

The first `dev` or `build` generates `public/data/world.json` (about 3 MB). Run `bun run data` to regenerate it.

## Data sources

| Data | Source | When |
| --- | --- | --- |
| Prices, 24h volume, item icons | [auctionhouse.tk.gg](https://auctionhouse.tk.gg/data/) `/api/m/{market}` | Live in the browser, cached 15 minutes |
| Loot tables, coin, levels, vendor prices | [cmangos classic-db](https://github.com/cmangos/classic-db) `Full_DB` dump | Build time |
| Spawns per zone | [pfQuest](https://github.com/shagu/pfQuest) `db/units.lua`, `db/objects.lua` | Build time |
| Herb and ore skill requirements | `data/sources/Lock.csv` from [wago.tools](https://wago.tools/db2/Lock) | Build time |
| Which NPCs are not farmable (guards, Argent Dawn, goblin towns) | `data/sources/FactionTemplate.csv`, `Faction.csv` from wago.tools, plus pfQuest's friendly flag | Build time |
| Zone maps | Wowhead Classic map images | Live in the browser |

Downloads are cached in `$TMPDIR/skinner-box`. In the browser, tk.gg responses are cached for 15 minutes with the Cache API.

## Scoring

- A zone's value per kill or node is the spawn-weighted average over the mobs or nodes in that zone that pass the filters.
- Gold per hour = kills or nodes per hour × expected loot × item value, plus coin for mobs.
- An item sells at the lower of its cheapest listing and its average sale price over the last 24h, minus the 5% AH cut. This keeps a sold-out market with only overpriced listings left from inflating the value.
- Units beyond the item's 24h sales volume per hour are valued at the vendor price. Soulbound items and items without sales are always vendored.
- Shared loot tables (world drops) are stored once in `world.json` and rolled per source with their expected number of rolls.
- Instances are not included: pfQuest has no open-world coordinates for them.

## Test

```sh
bun test
```

## License and disclaimer

Skinner Box is licensed under the GNU General Public License v3.0 or later; see [LICENSE](LICENSE). The loot data it generates comes from [cmangos classic-db](https://github.com/cmangos/classic-db), which is also GPL-3.0.

Skinner Box is a non-commercial fan project and is not affiliated with or endorsed by Blizzard Entertainment. World of Warcraft and its game content are trademarks and copyrights of Blizzard Entertainment. Use the game data for non-commercial purposes only.
