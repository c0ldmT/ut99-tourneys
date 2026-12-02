import { z } from 'zod';
import { Id } from './domain.js';

/**
 * Live map (experimental, decision 341): where the players, bots and monsters of a game are, a
 * few times a second, and the map's geometry for the website's live map. Everything of the
 * feature's protocol lives here; the unions in mod.ts and agent.ts only list these parts.
 */

const str = (max = 64) => z.string().max(max);
const int = z.number().int();

/** Samples per second the bridge asks the mod for (website setting). */
export const SPECTATE_HZ_MIN = 1;
export const SPECTATE_HZ_MAX = 10;

// --- Mod -> Bridge ----------------------------------------------------------------------------

/**
 * Mod 0.24.0: a player or bot of the live data (`i` = its statistics slot, after its `lr` line):
 * position in Unreal units, view yaw and pitch (0-255 for a full turn), velocity, flags (1
 * falling, 2 swimming, 4 firing, 8 ducking). Only while alive.
 */
export const ModPawnPosSchema = z.object({
  t: z.literal('pp'),
  mid: str(16),
  g: int.positive(),
  n: int.min(0).max(2),
  i: int.nonnegative().max(63),
  x: int,
  y: int,
  z: int,
  yw: int.min(0).max(255),
  pi: int.min(0).max(255),
  vx: int,
  vy: int,
  vz: int,
  f: int.nonnegative(),
  /** The weapon (one letter, `SHOT_CODES`): mod 0.25.0 while firing, 0.27.0 always (held). */
  w: str(2).optional(),
  /**
   * Mod 0.25.0, firing an instant hit weapon (or the pulse gun's beam, at most 810 units): where
   * the aim hits, traced from the eyes as the weapons do.
   */
  hx: int.optional(),
  hy: int.optional(),
  hz: int.optional(),
  /**
   * Mod 0.29.0: health and armour the pawn lost since its line of the sample before (missing:
   * none, the first sample of a life, or an older mod).
   */
  d: int.positive().optional(),
  /**
   * Mod 0.32.0 (decision 418): single shots of the shock and sniper rifle since the line before
   * (one per fire animation; the trigger held is only the firing flag); with shots, hx/hy/hz are
   * where the last one hit.
   */
  sh: int.nonnegative().max(15).optional(),
});

/**
 * Weapons and projectiles by their letter (mod 0.25.0): s shock, n sniper, m minigun,
 * e enforcer, p pulse/plasma, d ripper, f flak (chunk), k flak slug, r rockets, g grenade,
 * b bio, x redeemer, h impact hammer, c chainsaw, t translocator, o other. The pulse gun's
 * beam is a hit point of its shooter, like an instant hit.
 */
export const SHOT_CODES = 'snmepdfkrgbxhcto';

/**
 * Mod 0.25.0: flying projectiles of a sample (at most 16, the big ones first), `k` counts the
 * lines of the sample. `p`: entries separated by ";", each "code slot x y z vx vy vz" (slot -1
 * = no player, e.g. a monster's; velocity / 10).
 */
export const ModProjectilesSchema = z.object({
  t: z.literal('pj'),
  mid: str(16),
  g: int.positive(),
  n: int.min(0).max(2),
  k: int.min(0).max(15),
  p: str(240),
});

/**
 * Mod 0.26.0: movers (lifts, doors) that moved since they were last sent (and every 5 s those
 * away from their first key), `k` counts the lines of a sample. `m`: entries separated by ";",
 * each "name x y z pitch yaw roll" (actor name, location, rotation 0-65535).
 */
export const ModMoversSchema = z.object({
  t: z.literal('mv'),
  mid: str(16),
  g: int.positive(),
  n: int.min(0).max(2),
  k: int.min(0).max(15),
  m: str(240),
});

/**
 * Mod 0.30.0: the map's items (weapons, ammo, health, armour, powerups) as they lie in the level,
 * when one went away or came back, and every 5 s those that are away (for viewers who just came);
 * `k` counts the lines of a sample. `i`: entries separated by ";", each "x y z r" (the item's
 * location; r 0 there, -1 gone for good, else tenths of a second until it is back).
 */
export const ModItemsSchema = z.object({
  t: z.literal('it'),
  mid: str(16),
  g: int.positive(),
  n: int.min(0).max(2),
  k: int.min(0).max(15),
  i: str(240),
});

/**
 * Mod 0.24.0, Monster Hunt: a monster (at most 24 per sample, those with an enemy and bosses
 * first): its actor name (unique in the level), class, position, yaw, boss, health.
 */
export const ModMonsterPosSchema = z.object({
  t: z.literal('mp'),
  mid: str(16),
  g: int.positive(),
  n: int.min(0).max(2),
  id: str(32),
  c: str(24),
  x: int,
  y: int,
  z: int,
  yw: int.min(0).max(255),
  b: z.boolean(),
  h: int,
  /** Mod 0.28.1: the monster looks unlike the first of its class seen (its `ml` with this `l`). */
  l: int.min(1).max(31).optional(),
});

/**
 * Mod 0.27.0, Monster Hunt: how a monster class looks, once before its first `mp` line (and again
 * every 30 s): mesh, skin, multi skins (";" between slots, empty ones too), draw scale x 100.
 */
export const ModMonsterLookSchema = z.object({
  t: z.literal('ml'),
  mid: str(16),
  g: int.positive(),
  n: int.min(0).max(2),
  c: str(24),
  m: str(40),
  s: str(40).optional(),
  ms: str(56).optional(),
  d: int.min(1).max(9999),
  /**
   * Mod 0.28.1: the look of single monsters (a mapper's skin, size or mesh); the class's first
   * look seen has none, its `mp` lines neither. Before 0.28.1 the class defaults.
   */
  l: int.min(1).max(31).optional(),
});

// --- Bridge -> Mod ----------------------------------------------------------------------------

/**
 * Part of the snapshot while the live map is on: `hz` samples a second. Without the line in a
 * snapshot the mod sends no positions (also mods before 0.24.0, which ignore it).
 */
export const ModSpectateSchema = z.object({
  t: z.literal('spec'),
  hz: int.min(0).max(SPECTATE_HZ_MAX),
});

// --- Bridge -> Website ------------------------------------------------------------------------

/**
 * One sample of a game (run): players and bots by statistics slot (`i`, as in `match.state`
 * once the roster names it), monsters by id. Positions in Unreal units, yaw/pitch 0-255.
 */
export const PosSampleSchema = z.object({
  tournamentId: Id,
  matchId: Id,
  game: z.number().int().positive(),
  run: z.number().int().min(1).max(2).optional(),
  /** Unix ms and seconds since the game (run) went live (tenths). */
  at: z.number().int(),
  sec: z.number().nonnegative(),
  /** A human plays: the website holds the positions back like the live state. */
  humans: z.boolean(),
  pawns: z
    .array(
      z.object({
        i: z.number().int().nonnegative().max(63),
        /** Name and side (entrant id) as in the live state. */
        name: z.string().max(64),
        side: Id.nullable(),
        bot: z.boolean(),
        x: z.number().int(),
        y: z.number().int(),
        z: z.number().int(),
        yaw: z.number().int().min(0).max(255),
        pitch: z.number().int().min(0).max(255),
        vx: z.number().int(),
        vy: z.number().int(),
        vz: z.number().int(),
        flags: z.number().int().nonnegative(),
        /**
         * The weapon's letter: mod 0.25.0 while firing, 0.27.0 always (the weapon held); where
         * an instant hit aims only while firing.
         */
        weapon: z.string().max(2).optional(),
        hit: z.tuple([z.number().int(), z.number().int(), z.number().int()]).optional(),
        /** Mod 0.29.0: health and armour lost since the sample before (decision 381). */
        dmg: z.number().int().positive().optional(),
        /** Mod 0.32.0: single shots since the sample before (decision 418; missing: older mod). */
        fired: z.number().int().nonnegative().max(15).optional(),
      }),
    )
    .max(64),
  /** Mod 0.26.0: movers that moved, by actor name (rotation pitch/yaw/roll 0-65535). */
  movers: z
    .array(
      z.object({
        id: z.string().max(32),
        x: z.number(),
        y: z.number(),
        z: z.number(),
        p: z.number().int(),
        yw: z.number().int(),
        r: z.number().int(),
      }),
    )
    .max(64)
    .optional(),
  /**
   * Mod 0.30.0 (decision 388): items that went away or came back, and now and then those away:
   * their location, `r` 0 there, -1 gone for good, else seconds until they are back.
   */
  items: z
    .array(
      z.object({
        x: z.number().int(),
        y: z.number().int(),
        z: z.number().int(),
        r: z.number().min(-1),
      }),
    )
    .max(128)
    .optional(),
  /** Mod 0.25.0: projectiles in flight (velocity in Unreal units a second). */
  shots: z
    .array(
      z.object({
        k: z.string().max(1),
        /** The shooter's slot, -1 for none (a monster's). */
        i: z.number().int().min(-1).max(63),
        x: z.number().int(),
        y: z.number().int(),
        z: z.number().int(),
        vx: z.number().int(),
        vy: z.number().int(),
        vz: z.number().int(),
      }),
    )
    .max(32)
    .optional(),
  /**
   * Mod 0.27.0: how monster classes look (sent once in a while, keep them per game): class, mesh,
   * skin, multi skins per slot ('' none), draw scale.
   */
  monsterLooks: z
    .array(
      z.object({
        cls: z.string().max(24),
        mesh: z.string().max(40),
        skin: z.string().max(40),
        multi: z.array(z.string().max(56)).max(8),
        scale: z.number().positive().max(100),
        /** Mod 0.28.1: a look of single monsters of the class (`monsters[].look`). */
        look: z.number().int().min(1).max(31).optional(),
      }),
    )
    .max(32)
    .optional(),
  /**
   * Diagnostics of the bridge (decision 350), about every 5 s: what the bridge saw since the
   * last ones. `win` ms of the window, `n` samples sent, `gapMax` the longest time between two
   * (ms), `burst` samples sent less than half a step after the one before, `lines` position lines
   * of the mod, `loopMax`/`loopP99` how long the bridge's event loop was held up (ms), `assets`
   * map/texture/model reads, `assetMs` their time, `assetMax` the longest.
   */
  diag: z
    .object({
      win: z.number().int().nonnegative(),
      n: z.number().int().nonnegative(),
      gapMax: z.number().int().nonnegative(),
      burst: z.number().int().nonnegative(),
      lines: z.number().int().nonnegative(),
      loopMax: z.number().int().nonnegative(),
      loopP99: z.number().int().nonnegative(),
      assets: z.number().int().nonnegative(),
      assetMs: z.number().int().nonnegative(),
      assetMax: z.number().int().nonnegative(),
    })
    .optional(),
  monsters: z
    .array(
      z.object({
        id: z.string().max(32),
        cls: z.string().max(24),
        x: z.number().int(),
        y: z.number().int(),
        z: z.number().int(),
        yaw: z.number().int().min(0).max(255),
        boss: z.boolean(),
        health: z.number().int(),
        /** Mod 0.28.1: looks like `monsterLooks` with this `look` (not the class's first one). */
        look: z.number().int().min(1).max(31).optional(),
      }),
    )
    .max(64)
    .optional(),
});
export type PosSample = z.infer<typeof PosSampleSchema>;

/** Kinds of the map's actors the live map shows. */
export const LevelActorKindSchema = z.enum([
  'start',
  'weapon',
  'ammo',
  'health',
  'keg',
  'armor',
  'pads',
  'belt',
  'amp',
  'boots',
  'invis',
  'redeemer',
  'teleporter',
  'lift',
  'nav',
]);
export type LevelActorKind = z.infer<typeof LevelActorKindSchema>;

/**
 * A map's geometry (read by the bridge from the .unr, decision 341). Binary parts are base64
 * (little endian): `points` f32 x, y, z per point; `polys` u32 per polygon: surface index, vertex
 * count n, then n point indices (a convex fan, the order UT draws it). `surfs`: per BSP surface
 * the texture (index into `textures`, -1 none), UT's poly flags, normal, texture axes, base point
 * and pan (texture coordinates: u = (p - base) · tu + panU, divided by the texture's width). The
 * sky box and polygons in sky zones are left out. `play`: the box of the places players reach
 * (player starts, items, paths), with a margin.
 */
export const LevelPreviewSchema = z.object({
  map: z.string().max(64),
  title: z.string().max(128).optional(),
  author: z.string().max(128).optional(),
  points: z.string().max(4_000_000),
  polys: z.string().max(4_000_000),
  surfs: z
    .array(
      z.object({
        t: z.number().int().min(-1),
        f: z.number().int(),
        n: z.tuple([z.number(), z.number(), z.number()]),
        u: z.tuple([z.number(), z.number(), z.number()]),
        v: z.tuple([z.number(), z.number(), z.number()]),
        b: z.tuple([z.number(), z.number(), z.number()]),
        pu: z.number().int(),
        pv: z.number().int(),
      }),
    )
    .max(60_000),
  textures: z.array(z.string().max(128)).max(4000),
  actors: z
    .array(
      z.object({
        kind: LevelActorKindSchema,
        cls: z.string().max(64),
        x: z.number().int(),
        y: z.number().int(),
        z: z.number().int(),
        yaw: z.number().int().min(0).max(255),
      }),
    )
    .max(5000),
  bounds: z.object({
    min: z.tuple([z.number(), z.number(), z.number()]),
    max: z.tuple([z.number(), z.number(), z.number()]),
  }),
  play: z.object({
    min: z.tuple([z.number(), z.number(), z.number()]),
    max: z.tuple([z.number(), z.number(), z.number()]),
  }),
  /**
   * Decision 343, the map's light for the 3D view: static lights (position, radius in Unreal
   * units, brightness 0-1, colour 0-1; spotlights with a direction and the cosine of their cone),
   * the ambient light of each zone (by zone number) and the zone of each polygon (base64 u8, in
   * the order of `polys`). Missing in maps read before.
   */
  lights: z
    .array(
      z.object({
        x: z.number(),
        y: z.number(),
        z: z.number(),
        r: z.number().positive(),
        b: z.number().min(0).max(1),
        c: z.tuple([z.number(), z.number(), z.number()]),
        dir: z.tuple([z.number(), z.number(), z.number()]).optional(),
        cone: z.number().min(-1).max(1).optional(),
      }),
    )
    .max(8000)
    .optional(),
  zones: z
    .array(z.tuple([z.number(), z.number(), z.number()]))
    .max(64)
    .optional(),
  polyZones: z.string().max(400_000).optional(),
  /**
   * Movers (lifts, doors; decision 349): actor name, its first key (`at`, `rot`
   * pitch/yaw/roll 0-65535) and its polygons `count` from `first` in `polys` (after the level's;
   * in the world there). The live data (`movers` of a sample) moves them from there.
   */
  movers: z
    .array(
      z.object({
        name: z.string().max(32),
        at: z.tuple([z.number(), z.number(), z.number()]),
        rot: z.tuple([z.number().int(), z.number().int(), z.number().int()]),
        first: z.number().int().nonnegative(),
        count: z.number().int().positive(),
      }),
    )
    .max(512)
    .optional(),
});
export type LevelPreview = z.infer<typeof LevelPreviewSchema>;
