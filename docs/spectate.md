# Live map (experimental, decision 341)

A top view of the map a match is played on, with every player, bot and (Monster Hunt) monster
moving on it: live a few times a second and after each game as a replay. Off by default; an admin
turns it on under Settings › Bots & live (`spectate.enabled`, samples per second `spectate.hz`).

## How it works

```
UT mod (TourneyTracker)  --pp/mp lines-->  bridge (PosBoard)  --match.pos-->  website (SpectateService)
        ^ spec hz (snapshot)                      ^ tournament.sync spectateHz        |  SSE /tournaments/:id/spectate/stream
                                                                                     |  tracks: <DATA_DIR>/spectate/tracks/
website --asset.request level--> bridge reads Maps/<map>.unr --> LevelPreview --> <DATA_DIR>/spectate/levels/
```

- The mod sends positions only while the bridge puts `spec` with `hz > 0` into its snapshot; the
  bridge does that only while the website's setting is on. Older mods ignore the line.
- While a human plays, the website holds the positions back by `live.delaySec` (like the live
  state): positions are what a player could use on a second screen.
- Tracks (two samples a second per game or run) and the maps' geometry are gzip files in the data
  folder. Nothing is in the database (no migration). Tracks go with the tournament and after
  `live.replayDays`.
- Check a real map by eye on the bridge machine: `tourney-bridge level <UT>/Maps/<map>.unr --svg out.svg`.
- 3D (decision 342): the same geometry in three.js (loaded only when 3D is chosen) with the map's
  textures (`/tournaments/:id/spectate/texture`, PNGs kept in `<DATA_DIR>/spectate/textures/`).
  The bridge finds a map's own textures in its .unr. The map's static lights and zone light
  light it per vertex (decision 343).
- Models (decision 344): the bots wear their UT model and skin (`/tournaments/:id/spectate/looks`
  gives every bot's look; the mesh and skins come from the look preview, `/looks/mesh?anim=run`
  for the running animation); players get the standard model. Monsters stay balls. SkeletalChars (decision 352):
  the bridge poses and skins their skeletal meshes into the same vertex frames (`ut99/skeletal-mesh.ts`, part of the
  look preview, may stay).
- Shots (decision 347, mod 0.25.0): a firing pawn's `pp` line carries its weapon and, with an instant hit weapon or
  the pulse beam, where the aim hits; projectiles fly in `pj` lines. The bridge adds them to the sample (`weapon`,
  `hit`, `shots`); the website passes them on live (tracks keep no shots). 2D and 3D draw beams in the shooter's
  colour and projectiles as dots with a tail, flown on with their velocity between two samples.
- Lifts and doors (decision 349, mod 0.26.0): the bridge reads each mover's brush (its `Polys`) and puts it at its first
  key after the level's polygons (`movers` in `LevelPreview`, maps kept as `.v3`); the mod sends movers that moved
  (`mv`); 3D moves their meshes from the first key to the pose of the sample (glided between samples). Since
  decision 351 the 2D map draws their upward faces where they are, and tracks keep their poses for the replays.

- Timing and diagnostics (decision 350): the browser plays the samples on the bridge's timeline (`at`) behind a buffer
  that follows the jitter it measures (`core/live-clock.ts`), reopens a stream silent for 25 s (the stream sends `ping`
  every 10 s) and reports what it saw every 30 s (`POST /tournaments/:id/spectate/diag`). The bridge adds its own
  measurements to a sample about every 5 s (`diag`, stripped before the browsers). The website keeps them per game in
  `<DATA_DIR>/spectate/diag/` (`spectate-diag.ts`); admins download them under Settings › Bots & live
  (`GET /spectate/diag`, `/spectate/diag/:tournament/:file`, `/spectate/diag/bundle?hours=24`).

- Weapons and monsters (decisions 353, 354, mod 0.27.0): `pp` carries the weapon held; the 3D view names the followed
  player's weapon and draws the weapons' third person models on the models' weapon triangle (`MeshPreview.weapon`,
  meshes by name via `/looks/mesh?mesh=`). `ml` lines describe monster classes (mesh, skins, draw scale); the samples
  carry them (`monsterLooks`), the looks endpoint keeps them (`monsters`), 3D draws the monsters with their models.

- Shot effects (decision 355): `core/live-effects.ts` draws the shots in each weapon's look (3D with pooled sprites and
  meshes, 2D in the same colours) and finds the explosions (projectiles without a successor in the next sample).

- Deaths and hits (decisions 381, 382, mod 0.29.0): `pp` carries `d` (health and armour lost since the sample before),
  samples `pawns[].dmg`, tracks `damage`. `core/live-fx.ts` finds deaths (a pawn gone from the frame) and the hits that
  played; 2D draws a skull and rising numbers, 3D `core/live-gore.ts` bursts the body into UT's gib meshes (or chunks)
  with blood and shows the numbers as sprites.

- Items (decisions 388, 389, mod 0.30.0): `it` lines name an item by its location and say how long until it is back; samples
  `items`, tracks `items` (changes only). `core/live-pickups.ts` matches them to the map's items and plays them on the
  timeline; 2D fades taken items (power items with a ring and the seconds), 3D `core/live-pickups-3d.ts` draws UT's
  pickup meshes (or shapes) and hides taken ones.

- The view's overhaul (decisions 414-421):
  - 414: shock and sniper rifle shots are single beams that fade in 0.27 s (`core/live-beams.ts`, UT's pace until
    mod 0.32.0 counts them), full screen (or a fixed "cinema" when the browser refuses), a settings menu (names, outlines,
    bot thoughts, HUD, minimap; `tourney.lmap.opts`), the map's own light always (the even light is gone), names with
    health bars drawn over the 3D canvas in a fixed size (`core/live-labels.ts`), a ring on the ground in the side's or
    bot's colour, phones upright 4:3 and on their side the whole screen.
  - 415: the standing, the last kills and UT's announcements over the picture from the game's feed (`core/live-hud.ts`),
    live on the bridge's clock like the positions, in a replay on the game's seconds.
  - 416: the auto camera's director (`core/live-director.ts`: fights, streaks, bosses and monsters, amplifier) names
    its reason; a killcam; the chase camera keeps out of walls; an overview camera; following by a click on a figure,
    a name, the minimap, a chip (everybody of the game by side) or a key; outlines of figures behind walls.
  - 417: the replay's time bar with marks (`core/live-markers.ts`), kill before/after, 0.5x, the page's feed, trait
    episodes and momentum chart jump the replay there, links to a moment (`?g=1&t=1:23&cam=follow&p=Xan`).
  - 418 (mod 0.32.0): `pp` carries `sh`, the single shots since the line before, samples `pawns[].fired`.
  - 419: tracks version 2 keep the view's pitch and flags (`pose`), the weapon held, health/armour/powerups (from the
    live state, `onState`), single shots, projectiles, the monsters' view, health and look and the monster classes'
    looks: a replay looks like the live map. Version 1 tracks still play.
  - 420: what the bots are up to over their heads and in the HUD, their traits playing, a minimap, powerups glowing,
    bosses with a health bar, Monster Hunt objectives announced, an instant replay of the last 10 seconds live.
  - 421 (2D): signs per item kind, zoom and drag, trails, skulls stay 10 s, floors far from the highlighted player dimmed,
    names that would cover each other move below the dot.

## Removing the experimental mark

Set `SPECTATE_EXPERIMENTAL` in `apps/api/src/spectate/spectate.ts` to `false`. The website config
then says `experimental: false`; the badges go, the switch in the settings stays.

## Removing the feature

Everything lives in its own files; the other files only have small hooks, each marked with
"decision 341" or "live map".

Own files (delete):

- `packages/protocol/src/spectate.ts`
- `apps/bridge/src/spectate.ts`, `apps/bridge/src/ut99/level-preview.ts`, `apps/bridge/src/sim/fake-level.ts`,
  `apps/bridge/test/spectate.test.ts`
- `apps/api/src/spectate/` (settings schema, service, controller, diagnostics), `apps/api/test/spectate.test.ts`
- `apps/web/src/app/core/live-map.ts`, `apps/web/src/app/core/live-3d.ts`,
  `apps/web/src/app/core/live-3d-geometry.ts`, `apps/web/src/app/components/live-map.ts`,
  `apps/web/src/app/components/settings-spectate.ts`, `apps/web/test/live-map.test.ts`,
  `apps/web/test/live-3d.test.ts`, `apps/web/src/app/core/live-clock.ts`, `apps/web/test/live-clock.test.ts`, `apps/web/src/app/core/live-effects.ts`, `apps/web/test/live-effects.test.ts`,
  `apps/web/src/app/core/live-fx.ts`, `apps/web/src/app/core/live-gore.ts`, `apps/web/test/live-fx.test.ts`,
  `apps/web/src/app/core/live-pickups.ts`, `apps/web/src/app/core/live-pickups-3d.ts`, `apps/web/test/live-pickups.test.ts`,
  `apps/web/src/app/core/live-beams.ts`, `apps/web/src/app/core/live-director.ts`, `apps/web/src/app/core/live-hud.ts`,
  `apps/web/src/app/core/live-labels.ts`, `apps/web/src/app/core/live-markers.ts`, `apps/web/test/live-ux.test.ts`
- `mods/ut99-tournament/Classes/TourneyTracker.uc`
- this file

Hooks (remove the lines):

- protocol: `index.ts` (export), `mod.ts` (six schemas in the unions), `agent.ts` (`spectateHz`,
  asset kind `level`, `level` in `asset.data`, `MatchPos`, `anim` of a mesh request; may stay)
- bridge: `director.ts` (`spectateHz` option, `posBoard`, `setSpectateHz`, `spec` in the snapshot,
  `pp`/`mp` case, `clampHz`, `ms` in the live context), `live-board.ts` (`who`, `ms?`),
  `website/agent.ts` (`spectateHz` map, `pos` event, `level` asset, `anim` of a mesh, `bridgeLoad.noteAsset`), `cli.ts` (`level`), `director.ts` also the `pj`, `mv` and `it` cases,
  `index.ts` (export), `sim/mod-simulator.ts` (positions), `ut99/look-preview.ts` (textures
  also from Maps, the running animation `pickRun`; may stay), `sim/fake-packages.ts` (struct and string
  properties may stay), `test/harness.ts` (`spectateHz`)
- api: `app.ts` (controller, service), `agents/gateway.ts` (`match.pos`, `spectate.onState`), `settings/settings.service.ts`
  (`spectate` block, `setSpectate`), `tournaments/tournaments.service.ts` (`spectateHz` in the sync,
  `resyncActive`), `auth/auth.controller.ts` (`spectate` in the config), `bots/look-preview.service.ts` and
  `bots/looks.controller.ts` (`anim`, the `#run` key; may stay)
- web: `pages/match-page.ts` (`na-live-map` block, `spectate`, `mapFeed`, `mapReplays`, `mapSeek`, `seekable`, the
  `g` of a link), `components/kill-feed.ts`, `components/trait-log.ts`, `components/momentum-chart.ts` (`seekable`,
  `pick`; may stay), `core/brand.ts` (icons; may stay), `styles.css` (the `na-live-map` block and `.lmap-labels`), `components/settings-bots.ts`
  (`app-settings-spectate`), `core/api.ts` (seven methods, `anim` of `lookMesh`), `core/look-render.ts` (`Model` exported; may stay), `core/types.ts` (`spectate`),
  `core/i18n-dict.ts` (`lmap.*`, `lmapSet.*`), `core/i18n-errors.ts` (`live map of {name} not found`),
  `styles.css` (`.badge.exp`)
- mod: `TourneyCore.uc` (`Tracker`, `bSpecSeen`, `spec` case, the check at `sync end`, `SetSpectate`)
  and a new mod version; README, protocol.md
- data: `<DATA_DIR>/spectate/` can be deleted; the setting `spectate` in the settings table is ignored
