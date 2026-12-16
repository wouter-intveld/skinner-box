# Skinner Box

**Open the app: [skinner-box.startribe.eu](https://skinner-box.startribe.eu)**

Find out where to farm in WoW Forever. Skinner Box ranks zones by gold per hour for mobs, skinning, herbs, ore and fishing, using live auction house prices, Classic loot and spawn data, and drops counted by Forever players.

![Herb zones ranked by gold per hour, with the income breakdown, best loot and node map of the top zone](docs/ranking.webp)

- **Rank zones** by expected income for your level or skill, your pace and your auction house.
- **See where the gold comes from:** coin, vendor and auction income, the best loot, and the spawns on the map.
- **Search for an item or mob** to find the best zones to farm it.
- **Compare** up to three zones side by side.
- **Save and share** farms as favorites and links.

![Zones to farm Black Lotus, with its spots on the map and its price history](docs/target.webp)

The amounts are estimates. [Scoring](#scoring) explains how they are calculated and what they leave out.

## Run with Docker

To run your own copy, you only need Docker; Bun and Node are not required.

```sh
git clone https://github.com/wouter-intveld/skinner-box.git
cd skinner-box
docker compose up -d --build
```

Open http://localhost:8080. If port 8080 is taken, choose another one: `PORT=9000 docker compose up -d --build`.

Stop the app with `docker compose down`.

The image build downloads the game data and generates `world.json`, so it needs network access. Prices load live from tk.gg in the browser.

Over plain HTTP on another address than `localhost`, browsers do not offer the Cache API, so prices are fetched again on every load. Serve the app over HTTPS (for example behind a reverse proxy) to keep the one-hour price cache.

## Develop

```sh
bun install
bun run dev
```

`dev` and `build` generate `public/data/world.json` (about 4 MB) when it is missing or the generator changed. Run `bun run data` to regenerate it anyway.

## Deploy

The public site is a Cloudflare Worker that serves only static files, configured in `wrangler.jsonc`. The **Deploy** workflow (`.github/workflows/deploy.yml`) checks, tests, builds and deploys the app on every push to `main`, every night for new TSM averages, and when you start the workflow by hand. The first deploy of each week downloads the game data again. When a step fails, the last good version stays online.

The workflow needs two repository secrets: `CLOUDFLARE_API_TOKEN` (from the "Edit Cloudflare Workers" template) and `CLOUDFLARE_ACCOUNT_ID`. With the same two names in the environment, `bun run deploy` deploys from your own machine.

GitHub stops the nightly run after 60 days without activity in the repository. Enable the workflow again on the Actions page.

Favorites and preferences belong to the address of the site, so visitors lose them when the address changes.

## First visit

A short tour points new visitors to the auction house, the kind of farm with its level or skill, the pace and the ranked zones. Someone who opens a shared farm sees only the auction house step, since a link does not carry the sender's prices. The tour does not return after it is finished or skipped, and browsers with saved preferences from before the tour do not get it. **Show the tour** in the footer starts it again.

## Links

The address bar always describes the farm on screen, so a link, a refresh, a new tab and the Back and Forward buttons all show the same farm. **Copy link** next to the zone or target name copies it; when the browser blocks the clipboard, select the link that appears instead.

| Link | Shows |
| --- | --- |
| `?kind=mob&min=50&max=60&elites=0` | Ranked mob zones for levels 50 to 60, without elites |
| `?kind=skin&min=50&max=60&skill=300&elites=0` | Ranked skinning zones for levels 50 to 60 that skinning skill 300 reaches, without elites (skill up to 315) |
| `?kind=herb&skill=300`, `?kind=ore&skill=300` | Ranked herb or ore zones for that skill |
| `?kind=fish&skill=375`, `?kind=pool&skill=375` | Ranked open-water or pool fishing zones for that fishing skill, lures and pole included (up to 400) |
| `?kind=herb&skill=300&rank=frequent` | Ranked herb zones, ordered by frequent items + coin instead of expected income |
| `?item=2589&sort=spawns&mobs=0` | Where to farm an item, by most spawns (`sort=rate` for most per hour), with mobs that only drop it left out when something else yields it (`mobs=1` to include them) |
| `?mob=7443` | Where to farm one mob |

**Rank by** above the zones orders a ranking by expected income (the default, never written in a link) or by frequent items + coin (`rank=frequent`, see [Income breakdown](#income-breakdown)). The ranking stays when you change filters, pin a zone, switch to another kind of farm, follow the top result, or open a target and go back to the zones. It is part of the link and of a favorite, but not of your saved preferences. `rank=expected` is accepted and dropped from the link, since expected is the default. A link with any other `rank` value shows the expected ranking with a notice. Item and mob links ignore `rank`.

Add `&zone=618` to any link to pin that zone. Without `zone`, the view follows the best result as prices change; **Follow top result** removes a pin. When a link names an item or mob Skinner Box does not know, it shows the default rankings with a notice. When only the zone is unknown or has nothing to farm for that view, the farm stays on screen without the pin, and a notice says the best zone is shown instead.

A link does not carry your auction house, kills, nodes, casts or pools per hour, session length, or other saved preferences: everyone who opens it sees the farm with their own. Opening a link also leaves those preferences alone. Only changes you make yourself are saved, and a pinned zone never is. A level you change on a linked view is saved only when it fits your saved level range on its own; otherwise it changes only the view you see, and your saved levels stay as they were. The page without a query opens your saved filters or last target.

### Favorites

**Save farm** saves the displayed zone and farm options in **Favorites**, even when the zone is the automatic top result. **Copy link** still follows the top result unless you select a zone. Older favorites labeled **Follow top result** also keep that behavior. To save a specific zone instead, select the zone and use **Save farm**.

A favorite keeps its ranking: a farm saved while ranked by frequent items + coin reopens that way, and the list labels it **Frequent items + coin**. The same zone and filters ranked by expected income are a separate favorite.

Opening a favorite does not change your auction house, kills, nodes, casts or pools per hour, or other saved preferences. When a pinned zone no longer has anything to farm, the farm opens without the pin and the favorite keeps it. A favorite whose item or mob is not in the current game data stays in the list but cannot open; remove it with its remove button.

Favorites are stored only in this browser, under their own `farmFavorites` key in local storage, and every open tab shows the same list. Nothing is sent to a server, and clearing site data removes them. When the browser blocks storage or saving fails, changes still work in the tab and a notice says they are not saved. Limits: favorites are best-effort per browser, and when storage fails, changes made in several tabs at once can be lost.

Favorites saved before rankings could be chosen (storage version 1) or before skinning farms (version 2) still open as they are. The list is stored again, as version 3, only when you save or remove a favorite and that changes the list; opening favorites never rewrites it. A tab that still runs an older app cannot read a newer version: it keeps showing the list it loaded and says its changes are not saved. Reload that tab to save favorites from it again.

A link only works for people who can reach your instance. Over plain HTTP on an address other than `localhost`, browsers do not offer the clipboard, so **Copy link** shows the link to select instead.

### Comparing zones

The **Compare** box beside each ranked zone adds that zone to a side-by-side table of up to three zones, in the order you tick them. The table shows expected and frequent income for the session and per hour, the coin, vendor, net auction and infrequent parts per hour, and the spawns, with the same labels and rounding as the selected zone's breakdown. **Clear comparison** removes every zone, and each column's **Remove** button removes one zone.

The compared zones stay while you change the auction house, the kills, nodes, casts or pools per hour, the ranking or the session length. Their amounts always come from the prices on screen, also while other prices load or after they fail. A filter edit, a favorite or Back and Forward within the same activity keep the zones the new results still offer and remove the others, with a notice. A zone is never removed while prices load or tk.gg lists no houses: a picked zone that leaves the results then stays picked, and the count says so, until the prices settle and show whether it is still offered. Switching to another kind of farm, or opening an item or mob, ends the comparison, and coming back does not restore it.

The comparison exists only in the open tab. It is not part of a link, a favorite, the browser history or your saved preferences, so a refresh or a new tab starts without one. Ticking and removing zones loads no prices or price history.

## Data sources

| Data | Source | When |
| --- | --- | --- |
| Prices, 24h volume, item icons | [auctionhouse.tk.gg](https://auctionhouse.tk.gg/data/) `/api/m/{market}` | Live in the browser, cached until the market's next snapshot and for an hour at most |
| Average sale price, sale rate and daily sales per region | [TradeSkillMaster](https://tradeskillmaster.com/public-data) `forever/{region}/region/items.csv` | Daily on the public site; with Docker live, through its own server, cached for the 4 hours TSM gives it |
| Loot tables, skinning loot, coin, levels, vendor prices, fishing loot and skill per area, container contents, respawn times, how many herbs and veins can be up at once | [cmangos classic-db](https://github.com/cmangos/classic-db) `Full_DB` dump | Build time |
| Drops and coin counted by WoW Forever players per mob, mobs and items new in Forever, map spots of mobs pfQuest has no spawns for | [forever-db](https://github.com/foreverfraddons/forever-db) `forever.json` from its latest release | Build time |
| Open-water catches counted in WoW Forever per zone | [AzerothAngler](https://azerothangler.com/catch-rates) `data/forever/manifest.json` and the catch rates it names; the counts are Wowhead's WoW Forever fishing data, used with permission | Build time |
| Which zone each fishing subzone belongs to, and where it lies on the map | `AreaTable` and `WorldMapOverlay` from [wago.tools](https://wago.tools/db2/AreaTable), WoW Forever client build 1.60.1.71427 | Build time |
| Spawns per zone | [pfQuest](https://github.com/shagu/pfQuest) `db/units.lua`, `db/objects.lua` | Build time |
| Herb and ore skill requirements | `data/sources/Lock.csv` from [wago.tools](https://wago.tools/db2/Lock), WoW Forever client build 1.60.1.71427 | Build time |
| Which NPCs are not farmable (guards, Argent Dawn, goblin towns) | `data/sources/FactionTemplate.csv`, `Faction.csv` from wago.tools, plus pfQuest's friendly flag | Build time |
| Zone maps | Wowhead's WoW Forever map images | Live in the browser |
| Bounds of the zone maps, to place pfQuest's Classic positions on Forever's maps | wago.tools `UiMapAssignment` of a Classic and the Forever client | Build time |

Downloads are cached in `$TMPDIR/skinner-box`. In the browser, tk.gg responses are cached for an hour with the Cache API, because tk.gg asks for at most one poll per market per hour. tk.gg takes a snapshot of every market once an hour. The market list names the latest ones when the page loads, and tk.gg's WebSocket announces new ones while a tab is open. Cached prices from an older snapshot are then replaced at once, or when you return to a hidden tab. Without the WebSocket, a visible tab asks for its prices again every 15 minutes, which reaches tk.gg only when the cached response has expired. After a failed request, an open tab waits 15 minutes. Price history charts do not follow snapshots and can be an hour behind.

TSM's averages cover a whole region, all rulesets together, and are updated daily. An item tooltip says so when its auction price is more than double or less than half that average. They set the value only of listed items without sales in the last 24h (see Scoring). TSM allows no requests from other sites, so nginx (and Vite during development) fetches its files. The public site has no server: `bun run build:tsm` writes the files into `dist/` with only the columns the app reads. Its [terms](https://tradeskillmaster.com/public-data) ask for the credit in the footer and for at most one download per update.

## Scoring

- A zone's value per kill, node or pool is the average over the mobs, nodes or pools in that zone that pass the filters. Mobs weigh by how often they respawn: positions × respawns per hour. Herbs and ore weigh by how many appear per hour. Pools weigh by their number of spots, because several pool types share the same spots.
- Respawn times of mobs come from classic-db, averaged as respawns per hour over a mob's spawns. A mob without a time counts as 300 seconds, the classic-db median.
- Only a few of a herb's or vein's spots are up at once. classic-db groups the spots and limits how many of each group are up, for example one Black Lotus per zone, and gives rare veins such as Truesilver a small chance to replace a common one. Nodes per hour in a zone = spots up × respawns per hour, summed over the groups that name the zone. Part of the groups have the same 300 seconds for every herb and vein, a placeholder, so those use the time the other groups give the same node, for example 15 to 30 minutes for a Rich Thorium Vein, or else 5 to 10 minutes, the most common time. A node type without a group in a zone (about 4% of the spots) counts as an average herb or ore spot. The app shows the result next to the spots, for example "72 spots, about 2.5/h". The limits are Classic's: whether Forever changed them is not known.
- Kills and gathers per hour in a zone stop at what its spawns allow. One spawn that respawns every 450 seconds allows 8 kills an hour, so a zone where only a stray spawn passes the filters cannot rank on a full kill rate. The zone then shows as respawn-limited, and per-kill values, loot per hour and session amounts use the lower rate. Fishing and pools keep their own rate.
- Mobs without a regular spawn are left out of zone rankings: those classic-db spawns only during a holiday, invasion or war event, and those it spawns nowhere, unless Forever players killed at least 20. classic-db misses some ordinary mobs, so a few of those are left out too. The search still finds all of them, and they count for an item only when nothing else yields it. Mobs only Forever has stay in.
- Other players are not counted, so contested nodes yield less than shown.
- Gold per hour = kills, nodes, casts or pools per hour × (expected item value + expected coin per action). Each kind of farm has its own rate, saved with your preferences: 60 kills, skinned kills or nodes, 240 casts and 20 pools per hour by default.
- Containers that open without a key (fishing crates and trunks, clams, bloated fish, Message in a Bottle) contribute their expected items and coin, including contents of nested containers. Mob coin also includes kill money. Pool coin covers all catches in the pool. Locked chests and lockboxes count as the item itself, at its auction or vendor price.
- An item sells at the lower of its cheapest listing and its average sale price over the last 24h, minus the 5% AH cut. This keeps a sold-out market with only overpriced listings left from inflating the value.
- Units beyond the item's 24h sales volume per hour are valued at the vendor price. Soulbound items are always vendored.
- A listed item without sales in the last 24h counts at TSM's regional average sale price, or at its cheapest listing when that is lower, minus the AH cut. Only TSM's sale rate (the share of listings that sell) gets that price and the rest the vendor price, so an item at 491g with a sale rate of 31% counts for about 31% of its price. TSM's daily sales then cap the units per hour, as the 24h volume does for other items. Items that did sell here never use TSM's average, however far it is from today's price. Without TSM's data, or without sales in the region, the item is vendored. The tooltip shows the value as a TSM estimate and the loot table marks it with "~".
- Every positive drop chance is kept, however small, with four significant digits. Rare drops such as a 0.01% staff stay in `world.json` and in the target search.
- Shared loot tables (world drops) are stored once in `world.json` and rolled per source with their expected number of rolls.
- Mob drop rates and coin blend classic-db with what WoW Forever players counted (forever-db): rate = (corpses that held the item + w × classic-db rate) / (corpses looted + w). The classic-db rate counts as w kills: 20, or for a rare item as many kills as it takes to expect three drops (w = 3 / rate, so 3,000 kills for a 0.1% drop). It dominates for mobs with few recorded kills, and the Forever rate takes over as kills add up. On average the blend equals the classic-db rate at any number of kills, so a single lucky drop of a rare item barely moves it, and neither do kills without one. forever-db counts whether a corpse held the item, so a rate is multiplied by the item's average classic-db stack size. Coin per kill blends the same way, with 20 kills.
- Only a mob's own drops blend. Its shared loot tables (world drops) keep their classic-db rates, as do containers that open into their contents. A change under 1% of the classic-db count is left out.
- Mobs classic-db does not know count once players recorded at least 20 kills, with Forever's rates alone. Mobs pfQuest has no spawns for use forever-db's map spots.
- Zones new in Forever (Zephras Isle, Riverglades, Shen'dralas, and Mount Hyjal, which Classic did not use) come from forever-db's zone maps. Their open water uses the catches AzerothAngler recorded there alone, for the same fish as the blend, at the fishing skill AzerothAngler names, or else at the highest skill any fish caught there needs.
- A loot group drops at most one row. If explicit chances exceed 100% in total, CMaNGOS shuffles the rows and makes one cumulative roll. We average over all orders: 15% and 100% become 7.5% and 92.5%. Quest items can win that roll but add no value. Zero-chance rows share what all explicit chances leave, quest items included, so they get nothing in an overfull group.
- Instances are not included: pfQuest has no open-world coordinates for them.

### Skinning

- **Skinning** (`kind=skin`) ranks only mobs that can be skinned, filtered by level, elites and skinning skill. You kill each mob before you skin it, so a skinned kill is worth its drops, its coin and its skins together. A zone weighs its skinnable mobs and stops at what they allow, as for mobs; mobs that cannot be skinned are left out of the zone.
- Skins come from classic-db's skinning loot, with the same loot-group rules as drops. They keep classic-db's rates: forever-db counts skins per mob, but not over how many corpses. Mobs only Forever has have no skinning loot in classic-db, so they are left out of skinning, and Forever's new leathers such as Pristine Leather are not counted.
- A mob needs skinning skill by the Classic rule at its highest level: 1 up to level 10, (level − 10) × 10 up to level 20, and level × 5 above. Level 61 to 63 mobs need 305 to 315, so the skill goes up to 315. This rule is not checked against WoW Forever.
- The mob ranking leaves skins out. Skins show in their own rows in a mob's tooltip and target farm.
- The item search counts a mob's skins with its drops. A mob whose skins yield the item counts at the skinning rate, labeled "skinned" with the skill it needs, and always counts, also when mobs that only drop the item are left out. The search does not filter by your skinning skill, as it does not for herbs and ore.

The search finds items, mobs and zones. A zone opens in the ranking for the kind of farm on screen when the zone has it under the current filters. On the mob ranking, a zone whose mobs are all outside the levels on screen widens the levels to its mobs. Otherwise the zone opens for the first other kind it has, and as a last resort for its mobs at widened levels. Widened levels are not saved.

### Fishing

- **Open water** (`kind=fish`) is scored per cast. Fishing loot belongs to an area: a zone, or a subzone such as a coast with its own loot. A cast below the area's fishing skill catches nothing; at or above it, (skill − area skill + 5) % of casts catch something, and every cast catches from 95 points above the area's skill. A subzone without its own skill uses its zone's.
- You fish from one spot, so the app chooses the area with the highest hourly income after the sales cap. It uses your casts per hour, catch chance and current prices. The other areas of the zone are listed as alternatives.
- **Pools** (`kind=pool`) are scored per pool, like nodes. A pool's loot is its average number of catches (for example 3 for Floating Wreckage, 4 for fish schools) times one roll of its loot. A pool needs the fishing skill of the zone it spawns in. Several pool types share the same spots in a zone, so the spawn-weighted average already counts how often a spot is Floating Wreckage rather than a fish school.
- Catch chance does not shrink a pool's loot, since only a catch uses up the pool; it only costs time, which the pools-per-hour rate covers.
- A target farm uses the same rules with the skill of the ranking that **Back to zones** opens: open water counts per cast at that skill's catch chance, and pools count only in zones whose fishing skill it reaches. Open water below the area's skill is left out.
- Seasonal catches (Summer Bass, Winter Squid) are left out, like every other loot row with a condition.
- Open water in a zone with one fishing area blends classic-db with the catches counted in WoW Forever (AzerothAngler, from Wowhead), in the same way as mob drops: a classic-db rate counts as 20 catches, or as many as three expected catches take for a rare fish. The area's shared tables become its own loot for this, so every fish it yields can blend. A zone needs at least 200 recorded catches. Zones with coastal subzones keep classic-db, because the recorded catches do not say where in the zone they came from.
- Only fish AzerothAngler tracks change. Junk it does not track keeps its classic-db rate, so a zone may catch less than one fish per cast where Forever players caught junk that classic-db does not list. Pool fish (schools, and fish classic-db only gives from pools) and seasonal fish keep their classic-db rate, because the recorded catches include pools and one season. The other fish share what is left after classic-db's pool fish.
- Open water has no spawn points. On the Fishing map, a subzone is outlined where the game's world map outlines it, and the zone's pools you can fish are pinned, since their spots mark fishable water. A whole zone, and coasts and seas the world map does not outline, get no outline.

### Income breakdown

Every ranked zone splits its expected gold per hour in two ways. Both parts add up to the expected total.

- **By source:** coin, vendor and net auction. Auction is what the units sold on the AH bring in after the 5% cut (units sold × net price). An item valued with TSM's average counts here with its whole estimate, which includes the vendor price of the share that does not sell. Vendor is every other unit at its vendor price, including the units beyond the daily sales, soulbound items and items without sales here or in TSM's data.
- **By frequency:** frequent income is coin plus every item that averages at least one unit per hour (1 − 10⁻¹², so float noise from summing weighted loot does not matter). Infrequent income is every item below that.

The frequency of an item is the hourly quantity after weighting loot by spawns and combining its direct and shared drops, before sales caps, rounding and display. It is not the quantity sold. An item's whole value, auction and vendor parts together, counts as one or the other. "Frequent" says only that the average is at least one unit per hour, not that a drop is guaranteed. The hourly average cannot see stack sizes, so a stackable item that averages one unit per hour may arrive in rare large stacks and still count as frequent.

A session length projects these hourly totals (see below) and never reclassifies items, since an item that averages 0.5 units per hour is infrequent whether you farm for 15 or 60 minutes.

### Session estimates

**Session** next to the farming rate sets how long you plan to farm: 15, 30 or 60 minutes, or a custom whole number from 1 to 1440. The length is saved with your other preferences and is never part of a link or a favorite.

The estimates are display only. The **Kills in N min**, **Nodes in N min**, **Casts in N min** or **Pools in N min** figure next to the selected zone's name, the **In N min** column of the income breakdown, the earnings in each ranked zone, the second line in each loot table, and the expected quantity or planned kills in a target farm all scale the unrounded hourly values by minutes / 60. Rankings, hourly figures and the scoring rules above do not change with the session length, and changing it loads no prices or price history.

The ranked zones show the earnings of the chosen ranking: expected income, or frequent items + coin. The income breakdown of the selected zone shows both, per hour and for the session. Each amount there is rounded on its own, so its parts may not add up exactly, and amounts of 100 gold or more show no copper. The kills, nodes, casts or pools per hour change which items count as frequent, because an item's hourly quantity grows with the pace; the session length never does. Switching the ranking reorders the zones already priced and loads no prices or price history.

The AH sales cap scales the same way: a 30-minute session counts on selling half of the hourly share of the 24h volume, with the rest at the vendor price. Expected counts are averages over many kills or gathers, not guaranteed drops.

## Test

```sh
bun run check
bun test
```

`check` runs the type checks. The tests are in `tests/`, in folders that match the code they cover.

## License and disclaimer

Skinner Box is licensed under the GNU General Public License v3.0 or later; see [LICENSE](LICENSE). The loot data it generates comes from [cmangos classic-db](https://github.com/cmangos/classic-db), which is also GPL-3.0, and [forever-db](https://github.com/foreverfraddons/forever-db), which is GPL-3.0 with its Drop Tables counts under CC BY-SA 4.0 (see its `LICENSE-DATA.txt`). Open-water catch counts come from [AzerothAngler](https://azerothangler.com/) and Wowhead, used with permission.

Skinner Box is a non-commercial fan project and is not affiliated with or endorsed by Blizzard Entertainment. World of Warcraft and its game content are trademarks and copyrights of Blizzard Entertainment. Use the game data for non-commercial purposes only.
