import { z } from 'zod';
import {
  ModItemsSchema,
  ModMonsterLookSchema,
  ModMonsterPosSchema,
  ModMoversSchema,
  ModPawnPosSchema,
  ModProjectilesSchema,
  ModSpectateSchema,
} from './spectate.js';

/**
 * Bridge <-> UT mod line protocol ("flat JSON lines").
 *
 * Transport: TCP on 127.0.0.1. The mod is the client (UnrealScript TcpLink) and reconnects after
 * every level change, because all actors are destroyed on map travel. The bridge is the server
 * and holds all state; on every (re)connect it sends a full snapshot.
 *
 * Constraints, chosen so a tiny UnrealScript parser suffices and old TcpLink limits are safe:
 * - One JSON object per line, terminated by "\n" (a preceding "\r" is tolerated).
 * - Flat objects only: values are strings, integers or booleans. No nesting, no arrays, no floats.
 * - At most MAX_LINE_BYTES bytes per line including the newline.
 * - ASCII only. Non-ASCII characters are sent as JSON \uXXXX escapes.
 * - Field `t` is the message type. Keys are short to save bytes.
 * - Lists (bracket, standings, vote options, access list) are sent as one line per item,
 *   framed by a header line carrying the item count and a revision number.
 */

export const MOD_PROTOCOL_VERSION = 1 as const;
/** Conservative limit; can be raised once verified against 469f TcpLink. */
export const MAX_LINE_BYTES = 255;
/** Display names are cut to this length before they go on the wire. */
export const MAX_NAME_CHARS = 32;
/** Escaped byte budget for a name, so two names always fit into one bracket line. */
export const MAX_NAME_WIRE_BYTES = 48;
/** Class/texture names of a website bot (skin, face, voice, weapon) on the wire. */
export const BOT_REF_CHARS = 48;
/** Chat lines per bot sent to the mod (picked from its lines, spread over the occasions). */
export const BOT_MAX_LINES = 16;
/** Rivals per bot sent to the mod. */
export const BOT_MAX_RIVALS = 8;

const str = (max = 64) => z.string().max(max);
const int = z.number().int();
/** Player id: the PlayerReplicationInfo.PlayerID of the connection in the current level. */
const pid = int.nonnegative();
/** Side of a match: "a" = first entrant, "b" = second entrant. */
const side = z.enum(['a', 'b']);
/** Mod 0.31.0: a free for all numbers its sides "0" … "31" (Neuro Brawl, decision 397). */
const anySide = z.union([side, z.string().regex(/^\d{1,2}$/)]);

// ---------------------------------------------------------------------------------------------
// Mod -> Bridge
// ---------------------------------------------------------------------------------------------

export const ModToBridgeSchema = z.discriminatedUnion('t', [
  /** First line after connecting. `key` is the shared secret from the mod's ini. */
  z.object({
    t: z.literal('hello'),
    key: str(64),
    pv: int, // protocol version
    mv: str(16), // mod version
    eng: int, // engine version, e.g. 469
    lvl: str(64), // current map name
    gm: z.boolean(), // a match game was started on this level (running or just ended): keep the bridge state
  }),
  /** A player connected. `tk` is the token from the URL; the mod already decided the role from the access list. */
  z.object({
    t: z.literal('join'),
    pid,
    tk: str(64),
    name: str(MAX_NAME_CHARS),
    role: z.enum(['a', 'b', 's']),
  }),
  z.object({ t: z.literal('leave'), pid }),
  /** A connection without a valid token was rejected. */
  z.object({ t: z.literal('reject'), name: str(MAX_NAME_CHARS), why: str(32) }),
  z.object({ t: z.literal('ready'), pid }),
  /** Up to three ranked map choices; empty string = no choice. */
  z.object({ t: z.literal('vote'), pid, m1: str(), m2: str(), m3: str() }),
  /** Countdown finished, players spawned. */
  z.object({ t: z.literal('live'), mid: str(16), g: int.positive() }),
  /** Periodic score update (every few seconds and on every frag). */
  z.object({
    t: z.literal('score'),
    mid: str(16),
    g: int.positive(),
    sa: int,
    sb: int,
    tl: int, // seconds left, -1 = no time limit
    ot: z.boolean(), // overtime / sudden death active
  }),
  /** Game ended. */
  z.object({
    t: z.literal('end'),
    mid: str(16),
    g: int.positive(),
    sa: int,
    sb: int,
    w: anySide,
    /** `lms`: last man standing, one left (mod 0.31.0). */
    why: z.enum(['frag', 'time', 'sd', 'forfeit', 'lms']),
  }),
  /**
   * Mod 0.31.0, free for all: the final standing, sent with the statistics before `pse`. `r` =
   * "side:score" in order, 8 a line (`k` the line, `n` the sides).
   */
  z.object({
    t: z.literal('rk'),
    mid: str(16),
    g: int.positive(),
    k: int.nonnegative(),
    n: int.nonnegative().max(32),
    r: str(200),
  }),
  /** Mod 0.31.0, last man standing: the bot in slot `i` (side `sd`) is out on place `pl`. */
  z.object({
    t: z.literal('lo'),
    mid: str(16),
    g: int.positive(),
    n: int.min(0).max(2),
    i: int.nonnegative().max(63),
    sd: int.min(0).max(31),
    pl: int.positive().max(32),
  }),
  /**
   * Mod 0.7.3, kill feed: one line per kill of a player or by a player. `ks`/`vs` side of
   * killer and victim (0 = a, 1 = b, 2 = none: monster, world). `f` flags: 1 headshot, 2 first
   * blood, 4 suicide, 8 team kill, 16 monster killed, 32 (mod 0.16.0) the killer had the damage
   * amplifier. `sp` the killer's spree after the kill, `mk` multi kill (2 = double, 3 = multi,
   * ...; 0 = none). Mod 0.16.0: `kh` the killer's health after the kill (-1: no killer), `kd`
   * the distance between killer and victim in Unreal units.
   */
  z.object({
    t: z.literal('kf'),
    mid: str(16),
    g: int.positive(),
    k: str(MAX_NAME_CHARS),
    ks: int.min(0).max(99), // mod 0.31.0 free for all: side 0-31, nobody 99
    v: str(MAX_NAME_CHARS),
    vs: int.min(0).max(99),
    w: str(32),
    f: int.nonnegative(),
    sp: int.nonnegative(),
    mk: int.nonnegative(),
    kh: int.min(-1).optional(),
    kd: int.nonnegative().optional(),
  }),
  /** A match player disconnected during a live game (the mod paused the game). 1v1 only. */
  z.object({ t: z.literal('lost'), mid: str(16), s: side }),
  /**
   * Mod 0.12.0: a website bot said one of its chat lines (`n` name, `sd` side 0 a / 1 b / 2
   * none, `x` the line as said), for the kill feed.
   */
  z.object({
    t: z.literal('bs'),
    mid: str(16),
    g: int.positive(),
    n: str(MAX_NAME_CHARS),
    sd: int.min(0).max(2),
    x: str(160),
  }),
  /** Monster Hunt race: progress of the running team (every few seconds and on every death). */
  z.object({
    t: z.literal('rp'),
    mid: str(16),
    g: int.positive(),
    n: int.min(1).max(2), // run 1 or 2 of the game
    ms: int.nonnegative(), // run time so far, pauses excluded
    d: int.nonnegative(), // deaths in the team, bots included
    pts: int, // monster points of the team
    ml: int.nonnegative().optional(), // mod 0.16.0: monsters alive (friendly creatures excluded)
    mt: int.nonnegative().optional(), // mod 0.16.0: monsters at the start of the run
    bl: int.nonnegative().optional(), // mod 0.16.0: bosses alive
  }),
  /** Monster Hunt race: the run is over (exit reached, time limit, or no hunters left). */
  z.object({
    t: z.literal('runend'),
    mid: str(16),
    g: int.positive(),
    n: int.min(1).max(2),
    ms: int.nonnegative(),
    d: int.nonnegative(),
    pts: int,
    done: z.boolean(), // reached the exit before the time limit
  }),
  /**
   * Player statistics, sent right before `end` (n = 0) or `runend` (Monster Hunt, n = run): per
   * player or bot one `ps` and one `px` line, `pw` lines for the weapons, then `pse` with the
   * number of players. `i` links the lines of one player within the game.
   */
  z.object({
    t: z.literal('ps'),
    mid: str(16),
    g: int.positive(),
    n: int.min(0).max(2),
    i: int.nonnegative().max(63),
    tk: str(64), // the player's join token ('' for bots)
    bn: str(MAX_NAME_CHARS), // the bot's name ('' for players)
    s: anySide,
    k: int.nonnegative(), // kills
    d: int.nonnegative(), // deaths
    su: int.nonnegative(), // suicides
    tm: int.nonnegative(), // team kills
    sec: int.nonnegative(), // seconds in the game
  }),
  z.object({
    t: z.literal('px'),
    mid: str(16),
    g: int.positive(),
    n: int.min(0).max(2),
    i: int.nonnegative().max(63),
    hs: int.nonnegative(), // headshots
    fb: z.boolean(), // first blood
    bs: int.nonnegative(), // best spree
    sp: int.nonnegative(), // killing sprees (5 in a row)
    m2: int.nonnegative(), // double kills
    m3: int.nonnegative(), // multi kills
    m4: int.nonnegative(), // ultra kills
    m5: int.nonnegative(), // monster kills (multi kill level)
    mk: int.nonnegative(), // Monster Hunt: monsters killed
    mp: int, // Monster Hunt: monster points
    dd: int.nonnegative().optional(), // mod 0.16.0: damage dealt to opponents (and monsters)
    dt: int.nonnegative().optional(), // mod 0.16.0: damage taken
    ua: int.nonnegative().optional(), // mod 0.16.0: damage amplifiers taken
    ub: int.nonnegative().optional(), // mod 0.16.0: shield belts taken
    ur: int.nonnegative().optional(), // mod 0.16.0: body armour taken
    uk: int.nonnegative().optional(), // mod 0.16.0: kegs o' health taken
  }),
  z.object({
    t: z.literal('pw'),
    mid: str(16),
    g: int.positive(),
    n: int.min(0).max(2),
    i: int.nonnegative().max(63),
    w: str(32), // weapon name
    c: int.positive(), // kills with it
  }),
  /**
   * Mod 0.17.0, trait log: a Dream Team trait's counters in the game (run), one line per trait
   * of a bot before `pse`: uses (episodes, dodges, hits ...), seconds active, kills and deaths
   * while active, values (healed, damage prevented, extra damage dealt / taken ...).
   */
  z.object({
    t: z.literal('pt'),
    mid: str(16),
    g: int.positive(),
    n: int.min(0).max(2),
    i: int.nonnegative().max(63),
    c: z.string().regex(/^[a-z]{2}$/), // the trait's mod code (btrt)
    a: int.nonnegative(),
    s: int.nonnegative(),
    k: int.nonnegative(),
    d: int.nonnegative(),
    v: int.nonnegative(),
    w: int.nonnegative(),
  }),
  /**
   * Mod 0.19.0 (decision 257): measures of a bot in the game (run), before `pse`: weapon
   * switches (`ws`, in a fight `wf`), fight switches followed by a shot within 10 s (`wn`) and
   * the time to it (`wq`, tenths of a second), seconds with an enemy (`ef`) and of them with the
   * enforcer (`ee`), retreat episodes by the health at their start (`r0` 90+, `r1` 40-89, `r2`
   * below 40) and their end (`k` a kill meanwhile, `d` died, `n` nothing), power items and kegs
   * taken (`it`), the seconds they had waited (`iw`, at most 60 each) and taken within 3 s of
   * their respawn (`iq`).
   */
  z.object({
    t: z.literal('pm'),
    mid: str(16),
    g: int.positive(),
    n: int.min(0).max(2),
    i: int.nonnegative().max(63),
    ws: int.nonnegative(),
    wf: int.nonnegative(),
    wn: int.nonnegative(),
    wq: int.nonnegative(),
    ef: int.nonnegative(),
    ee: int.nonnegative(),
    es: int.nonnegative().optional(), // mod 0.19.1: switches from a living enemy to another one
    r0k: int.nonnegative(),
    r0d: int.nonnegative(),
    r0n: int.nonnegative(),
    r1k: int.nonnegative(),
    r1d: int.nonnegative(),
    r1n: int.nonnegative(),
    r2k: int.nonnegative(),
    r2d: int.nonnegative(),
    r2n: int.nonnegative(),
    it: int.nonnegative(),
    iw: int.nonnegative(),
    iq: int.nonnegative(),
  }),
  /** Mod 0.19.0: a bot's suicides by damage type (falls, kill zones, own weapons). */
  z.object({
    t: z.literal('pu'),
    mid: str(16),
    g: int.positive(),
    n: int.min(0).max(2),
    i: int.nonnegative().max(63),
    u: str(32), // the damage type (Fell, Burned, RocketDeath ...)
    c: int.positive(),
  }),
  /** Mod 0.17.0, trait log: an episode of a trait ended (live): start, length, kills, died. */
  z.object({
    t: z.literal('tv'),
    mid: str(16),
    g: int.positive(),
    n: int.min(0).max(2),
    i: int.nonnegative().max(63),
    c: z.string().regex(/^[a-z]{2}$/),
    s: int.nonnegative(), // seconds into the game when it started
    d: int.nonnegative(), // seconds it lasted
    k: int.nonnegative(),
    x: int.min(0).max(1), // 1: the bot died in it
  }),
  /** Mod 0.17.0, Monster Hunt: an objective of the map and its state (on every change). */
  z.object({
    t: z.literal('ob'),
    mid: str(16),
    g: int.positive(),
    n: int.min(1).max(2),
    j: int.nonnegative().max(31), // its index
    of: int.min(1).max(32), // objectives on the map
    st: int.min(0).max(2), // 0 not yet active, 1 active, 2 completed
    m: str(160),
  }),
  z.object({
    t: z.literal('pse'),
    mid: str(16),
    g: int.positive(),
    n: int.min(0).max(2),
    c: int.nonnegative(), // number of players sent
    sec: int.nonnegative(), // game (run) duration in seconds, pauses excluded
  }),
  // Live data (mod 0.16.0), only while a game (Monster Hunt: run) is live. `n` is the run (0 in
  // deathmatch), `i` the statistics slot of the player or bot (as in `ps`).
  /** Live roster: a player or bot of the game got a slot (also again after a reconnect). */
  z.object({
    t: z.literal('lr'),
    mid: str(16),
    g: int.positive(),
    n: int.min(0).max(2),
    i: int.nonnegative().max(63),
    nm: str(MAX_NAME_CHARS), // name in the game
    sd: int.min(0).max(31), // side 0 = a, 1 = b (mod 0.31.0 free for all: 0-31)
    b: z.boolean(), // a bot
    tk: str(64), // the player's join token ('' for bots)
  }),
  /**
   * State of a player or bot, once a second when it changed (else every 5 s): alive, health,
   * armour (sum of the armour charges), weapon, powerups (bits 1 damage amplifier, 2 shield belt,
   * 4 invisibility, 8 jump boots), seconds of damage amplifier left.
   */
  z.object({
    t: z.literal('st'),
    mid: str(16),
    g: int.positive(),
    n: int.min(0).max(2),
    i: int.nonnegative().max(63),
    al: z.boolean(),
    h: int,
    a: int.nonnegative(),
    w: str(24),
    pu: int.nonnegative(),
    ut: int.nonnegative(),
    /** Mod 0.28.0: ammo of the weapon held (-1: none, or a weapon without ammo). */
    am: int.min(-1).optional(),
  }),
  /** Mod 0.28.0, trait log: an episode of a trait began (live; its end is the `tv` line). */
  z.object({
    t: z.literal('ts'),
    mid: str(16),
    g: int.positive(),
    n: int.min(0).max(2),
    i: int.nonnegative().max(63),
    c: z.string().regex(/^[a-z]{2}$/),
    s: int.nonnegative(), // seconds into the game when it started
  }),
  /**
   * Counters of a player or bot every 5 s, all since the start of the game (run): kills, deaths,
   * suicides, damage dealt to opponents (and monsters), damage taken, ping and packet loss
   * (players; 0 for bots); mod 0.17.0: monsters killed (Monster Hunt).
   */
  z.object({
    t: z.literal('sx'),
    mid: str(16),
    g: int.positive(),
    n: int.min(0).max(2),
    i: int.nonnegative().max(63),
    k: int.nonnegative(),
    d: int.nonnegative(),
    su: int.nonnegative(),
    dd: int.nonnegative(),
    dt: int.nonnegative(),
    pg: int.nonnegative(),
    pl: int.nonnegative(),
    mk: int.nonnegative().optional(),
  }),
  /** A player or bot took an item. */
  z.object({
    t: z.literal('pk'),
    mid: str(16),
    g: int.positive(),
    n: int.min(0).max(2),
    i: int.nonnegative().max(63),
    it: z.enum(['amp', 'belt', 'armor', 'keg', 'invis', 'boots', 'redeemer']),
  }),
  /**
   * A bot changed what it is doing (at most every 5 s per bot): `s` state code (atk attack, chg
   * charge, tac tactical move, ret retreat, hunt, roam, item going for an item, camp), `tg` its
   * target (enemy name, item name, '' none).
   */
  z.object({
    t: z.literal('bt'),
    mid: str(16),
    g: int.positive(),
    n: int.min(0).max(2),
    i: int.nonnegative().max(63),
    s: z.enum(['atk', 'chg', 'tac', 'ret', 'hunt', 'roam', 'item', 'camp']),
    tg: str(32),
  }),
  /** A chat command the bridge decides on, e.g. "start" (team captain starts with bots). */
  z.object({ t: z.literal('cmd'), pid, c: str(16) }),
  z.object({ t: z.literal('hb'), up: int.nonnegative() }), // heartbeat, uptime in seconds
  z.object({ t: z.literal('err'), msg: str(200) }),
  /**
   * Answer to `describe` (mod 0.14.1+): the bot class's defaults that UT's setup menu works with.
   * ok=false: the class does not load or is no bot (or its values do not fit on one line).
   */
  z.object({
    t: z.literal('model'),
    i: int.nonnegative(), // the request's number
    ok: z.boolean(),
    m: str(64).optional(), // mesh name without package (skins start with it), e.g. "TSkM"
    ms: z.boolean().optional(), // bIsMultiSkinned: skins with faces
    vm: str(64).optional(), // VoicePackMetaClass, e.g. "BotPack.VoiceMale"
    v: str(64).optional(), // VoiceType (the class's own voice)
    s: str(64).optional(), // DefaultSkinName
  }),
  // Live map (mod 0.24.0, decision 341): positions, see spectate.ts.
  ModPawnPosSchema,
  ModMonsterPosSchema,
  ModProjectilesSchema,
  ModMoversSchema,
  ModMonsterLookSchema,
  ModItemsSchema,
]);
export type ModToBridge = z.infer<typeof ModToBridgeSchema>;

// ---------------------------------------------------------------------------------------------
// Bridge -> Mod
// ---------------------------------------------------------------------------------------------

export const ModPhaseSchema = z.enum([
  'lobby', // waiting for check-in / between phases
  'vote', // map vote open for the next match
  'ready', // map loaded, waiting for both players to ready up
  'countdown',
  'live',
  'paused',
  'post', // game over screen, next match is being prepared
  'finished', // tournament over
]);
export type ModPhase = z.infer<typeof ModPhaseSchema>;

export const BridgeToModSchema = z.discriminatedUnion('t', [
  z.object({ t: z.literal('welcome'), pv: int, rev: int }),
  /** Tournament name for the HUD. */
  z.object({ t: z.literal('title'), name: str(64) }),
  /** Snapshot framing: everything between sync begin and end replaces the mod's state. */
  z.object({ t: z.literal('sync'), st: z.enum(['begin', 'end']), rev: int }),
  /** Current phase. `sec` = seconds until the phase times out (-1 = none). */
  z.object({ t: z.literal('phase'), p: ModPhaseSchema, mid: str(16), sec: int }),
  /** Current match and rules for the running level. */
  z.object({
    t: z.literal('match'),
    mid: str(16),
    g: int.positive(), // game number in series
    bo: int.positive(),
    wa: int.nonnegative(), // series wins side a
    wb: int.nonnegative(),
    na: str(MAX_NAME_CHARS), // display name side a
    nb: str(MAX_NAME_CHARS),
    fl: int.nonnegative(), // frag limit (team score in team games), 0 = none
    tl: int.nonnegative(), // time limit minutes, 0 = none
    ts: int.min(1).max(5), // players per side: 1 = one on one, else team deathmatch
    ff: int.min(0).max(100), // team games: friendly fire in percent
    /** Bot AI help (deathmatch only): 0 off, 1 failsafe against idle bots, 2 also duel mode. */
    ai: int.min(0).max(2).optional(),
    /**
     * Mod 0.13.0, skill curve (all game types): 1 = bots on the tournament's curve instead of
     * UT's novice switch, 0 = UT's own levels. Missing = on.
     */
    sc: int.min(0).max(1).optional(),
    /** Mod 0.31.0: a free for all of bots (Neuro Brawl), the bot lines number the sides. */
    ffa: z.boolean().optional(),
  }),
  /**
   * A bot playing for a side. 1v1: the side is a bot (sent with the match). Team games: the bots
   * that fill a team, sent with the countdown, and bots standing in for disconnected players.
   */
  z.object({
    t: z.literal('bot'),
    s: anySide,
    name: str(MAX_NAME_CHARS),
    sk: int.min(0).max(7),
    cls: str(128),
  }),
  /** Team games: a bot joins the running game for a side (stands in for a disconnected player). */
  z.object({
    t: z.literal('botadd'),
    s: side,
    name: str(MAX_NAME_CHARS),
    sk: int.min(0).max(7),
    cls: str(128),
  }),
  /**
   * Website bots, sent before their `bot`/`botadd` line: look (skin, face, voice; "" = the
   * class default) and how they play (`btr`, values x100: accuracy, alertness, strafing and
   * combat style -100..100, camping 0..100). Without these lines the mod uses the server's bot
   * configuration of that name, as before.
   */
  z.object({
    t: z.literal('bcfg'),
    name: str(MAX_NAME_CHARS),
    skn: str(BOT_REF_CHARS),
    fac: str(BOT_REF_CHARS),
    vc: str(BOT_REF_CHARS),
  }),
  z.object({
    t: z.literal('btr'),
    name: str(MAX_NAME_CHARS),
    fw: str(BOT_REF_CHARS), // favourite weapon class, "" = none
    acc: int.min(-100).max(100),
    alt: int.min(-100).max(100),
    cs: int.min(-100).max(100),
    cmp: int.min(0).max(100),
    str: int.min(-100).max(100),
    jmp: z.boolean(),
  }),
  /**
   * Mod 0.9.0, Unreal Dream Team: the bot's game traits (after `btr`), `c` codes separated by
   * commas: sa start armour 25, tf -10 % damage taken, ad faster for 3 s after a kill, gc +20 %
   * damage dealt and taken, vp 15 % of the damage dealt as health, px survives one lethal hit
   * per game with 50 health; mod 0.10.0 behaviour: aa vulture (hurt: retreats to health), kz
   * kamikaze (flak, charges), bs berserker (hurt: no retreat), rg revenant (hunts its last
   * killer), bh bounty hunter (hunts the leader); mod 0.11.0: sn sniper's nest (high points
   * with the sniper rifle), tp team player (focus fire in team games), sd shuffle dancer (dodges
   * in a fight), ic item controller (armour, belts and amplifiers at respawn time); mod 0.14.0
   * values traits as edges on the skill curve: sh steady hand, wd watchdog, ss side-stepper, ph
   * patient hunter, ee eagle eye, ar all-rounder; mod 0.15.0: dd daredevil, bo bouncer. Unknown
   * codes are ignored. Mod 0.17.0: `mf` the Monster Hunt focus (-2 … 2, missing: 0); `c` may
   * then be empty. Mod 0.19.2 changed effects, not codes (decision 259: tf -15 %, vp 11 %, …).
   */
  z.object({
    t: z.literal('btrt'),
    name: str(MAX_NAME_CHARS),
    c: str(64),
    mf: int.min(-2).max(2).optional(),
  }),
  /**
   * Mod 0.20.0, Unreal Dream Team prestige (after `btrt`): one digit 0-3 per stat in the order
   * aim, react, dodge, view, tough, fire, armour, sprint, ammo (`prestigeCode` in packages/udt).
   * Without the line the bot has none.
   */
  z.object({
    t: z.literal('bprs'),
    name: str(MAX_NAME_CHARS),
    p: z.string().regex(/^[0-3]{9}$/),
  }),
  /**
   * Mod 0.21.0, a library bot's signature (decision 272, after `bprs`): `s` code letter and
   * level (w weapon, m marksman, s streak, k multi, t tough, o opener, h home; 1 or 2), `w` the
   * weapon's class name (weapon), `m` the map (home). Without the line the bot has none.
   */
  z.object({
    t: z.literal('bsig'),
    name: str(MAX_NAME_CHARS),
    s: z.string().regex(/^[wmsktoh][12]$/),
    w: str(32).optional(),
    m: str(64).optional(),
  }),
  /**
   * A bot's personality (sent with its config): `tk` chance in percent to say something on an
   * occasion; then up to BOT_MAX_LINES `bsay` lines (`k` occasion, `x` text with placeholders
   * {me} {victim} {killer} {map}) and `brv` lines (`r` rival's name in the game, `lv` 1 rival,
   * 2 nemesis). A new `bpers` for a name replaces its lines and rivals.
   */
  z.object({ t: z.literal('bpers'), name: str(MAX_NAME_CHARS), tk: int.min(0).max(100) }),
  /**
   * Mod 0.7.1: the bot's latest bet with Neuro (after `bpers`): `w` won, `amt` Neuro won or
   * lost, `pk` whom it backed. At the start of its next game the bot may say a `bwon`/`blost`
   * line ({amount} {pick}) instead of a start line.
   */
  z.object({
    t: z.literal('bbet'),
    name: str(MAX_NAME_CHARS),
    w: z.boolean(),
    amt: int.min(0),
    pk: str(MAX_NAME_CHARS),
  }),
  z.object({
    t: z.literal('bsay'),
    name: str(MAX_NAME_CHARS),
    k: z.enum(['start', 'kill', 'death', 'win', 'loss', 'rkill', 'rdeath', 'bwon', 'blost']),
    x: str(160),
  }),
  /**
   * Mod 0.7.4, after the bot lines of a match: a player's dedication (Neuro shop). A website bot
   * that frags player `to` may say `x` (`k` kill), one fragged by `to` may say it (`k` death);
   * placeholders as in `bsay`. Cleared by the next `match` line.
   */
  z.object({
    t: z.literal('ded'),
    to: str(MAX_NAME_CHARS),
    k: z.enum(['kill', 'death']),
    x: str(160),
  }),
  z.object({
    t: z.literal('brv'),
    name: str(MAX_NAME_CHARS),
    r: str(MAX_NAME_CHARS),
    lv: int.min(1).max(2),
  }),
  /**
   * Monster Hunt race, sent with the match: which side runs on this level (the other team
   * watches), the penalty per death and the other team's finished run of this game (p* fields,
   * pt = -1 if this is the first run).
   */
  z.object({
    t: z.literal('race'),
    rs: side,
    n: int.min(1).max(2),
    pen: int.nonnegative(), // seconds per death
    pt: int.min(-1), // other team: final time in ms (time + penalty)
    pd: int.nonnegative(),
    pp: int,
    pf: z.boolean(),
    // Monster Hunt settings, applied by the mod when the next level loads (MonsterHunt reads its
    // config from MonsterHunt.ini, not from Tourney.ini): lives (0 = unlimited), monster skill,
    // weapon stay, hardcore.
    lv: int.min(0).max(99),
    mk: int.min(0).max(7),
    ws: z.boolean(),
    hc: z.boolean(),
    wf: z.boolean(), // bots use the bot AI enhancements (TourneyMHBotExtension); always true now
  }),
  /**
   * Monster Hunt, after `race`: the map's record (final time in ms, -1 = none, -2 = no records:
   * the HUD hides the line) and who holds it.
   * `rn`: a better finish in this run is a new record (the tournament counts for the statistics).
   */
  z.object({ t: z.literal('mrec'), ms: int.min(-2), by: str(MAX_NAME_CHARS), rn: z.boolean() }),
  /** Team games: a stand-in bot leaves (the player is back). */
  z.object({ t: z.literal('botdel'), name: str(MAX_NAME_CHARS) }),
  /** Team games: the bridge declared a side ready (all ready, captain start, bot team). */
  z.object({ t: z.literal('tready'), s: side }),
  /** Access list header + entries. Role a/b = match player of the current match, s = spectator. */
  z.object({ t: z.literal('acl'), n: int.nonnegative(), rev: int }),
  z.object({
    t: z.literal('acle'),
    tk: str(64),
    name: str(MAX_NAME_CHARS),
    r: z.enum(['a', 'b', 's']),
  }),
  /** Incremental access change outside a snapshot. */
  z.object({
    t: z.literal('acladd'),
    tk: str(64),
    name: str(MAX_NAME_CHARS),
    r: z.enum(['a', 'b', 's']),
  }),
  z.object({ t: z.literal('acldel'), tk: str(64) }),
  /** Asks for a bot class's defaults (mod 0.14.1+, answered with `model`). */
  z.object({ t: z.literal('describe'), i: int.nonnegative(), c: str(64) }),
  /** Map vote: header, one line per option, closed by vclose. */
  z.object({ t: z.literal('vopen'), mid: str(16), n: int.positive(), sec: int.positive() }),
  z.object({ t: z.literal('vmap'), i: int.positive(), map: str(64), title: str(64) }),
  z.object({ t: z.literal('vclose'), map: str(64) }),
  /**
   * Load a map for a match. The mod performs the ServerTravel to `map` + its own game class + `opt`
   * (extra URL options such as "?mutator=BotPack.InstaGibDM").
   */
  z.object({
    t: z.literal('travel'),
    map: str(64),
    mid: str(16),
    g: int.positive(),
    opt: str(100),
    /** Mod 0.31.0: the game class to travel with (else the running one). */
    gc: str(64).optional(),
  }),
  z.object({ t: z.literal('cd'), sec: int.positive() }),
  z.object({ t: z.literal('pause'), on: z.boolean(), why: str(100) }),
  /** Ends the current game, e.g. after a forfeit decided by the bridge. */
  z.object({ t: z.literal('abort'), mid: str(16), w: side, why: str(32) }),
  /** Bracket for the HUD: header + one line per match + end. */
  z.object({
    t: z.literal('brh'),
    fmt: z.enum(['single', 'double']),
    size: int.positive(),
    n: int.nonnegative(),
    rev: int,
  }),
  z.object({
    t: z.literal('brm'),
    id: str(16),
    s: z.enum(['W', 'L', 'GF']),
    r: int.positive(),
    i: int.positive(),
    na: str(MAX_NAME_CHARS), // "" = not determined yet
    nb: str(MAX_NAME_CHARS),
    sa: int, // -1 = no score
    sb: int,
    st: z.enum(['w', 'r', 'c', 'v', 'l']), // waiting, ready, completed, void, live
    w: z.enum(['a', 'b', '']),
  }),
  /** Standings for the HUD: header + one line per entrant. */
  z.object({ t: z.literal('sth'), n: int.nonnegative(), rev: int }),
  z.object({
    t: z.literal('ste'),
    name: str(MAX_NAME_CHARS),
    pl: int, // placement, 0 = still in
    w: int.nonnegative(),
    l: int.nonnegative(),
    bot: z.boolean(),
  }),
  /** Big warning in the middle of one player's screen (e.g. last reconnect before a forfeit). */
  z.object({ t: z.literal('warn'), pid: int, msg: str(160) }),
  /** Message to everyone (pid = -1) or one player. */
  z.object({ t: z.literal('say'), pid: int, msg: str(160) }),
  // Live map (decision 341): positions on or off, see spectate.ts.
  ModSpectateSchema,
]);
export type BridgeToMod = z.infer<typeof BridgeToModSchema>;

// ---------------------------------------------------------------------------------------------
// Encoding helpers
// ---------------------------------------------------------------------------------------------

export class ModLineError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ModLineError';
  }
}

/** Escapes everything outside printable ASCII as \uXXXX. */
function asciiJson(value: unknown): string {
  return JSON.stringify(value).replace(
    /[\u007f-￿]/g,
    (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'),
  );
}

function assertFlat(obj: Record<string, unknown>): void {
  for (const [k, v] of Object.entries(obj)) {
    const ok =
      typeof v === 'string' ||
      typeof v === 'boolean' ||
      (typeof v === 'number' && Number.isInteger(v));
    if (!ok) throw new ModLineError(`field "${k}" must be a string, integer or boolean`);
  }
}

/** Serializes a bridge->mod message to one wire line (with trailing newline). */
export function encodeModLine(message: BridgeToMod | ModToBridge): string {
  assertFlat(message as Record<string, unknown>);
  const line = asciiJson(message) + '\n';
  if (line.length > MAX_LINE_BYTES) {
    throw new ModLineError(
      `line has ${line.length} bytes, max is ${MAX_LINE_BYTES}: ${line.slice(0, 60)}...`,
    );
  }
  return line;
}

/** Parses and validates a mod->bridge line. Throws ModLineError on garbage. */
export function decodeModToBridge(line: string): ModToBridge {
  return decode(line, ModToBridgeSchema);
}

/** Parses and validates a bridge->mod line (used by the mod simulator and tests). */
export function decodeBridgeToMod(line: string): BridgeToMod {
  return decode(line, BridgeToModSchema);
}

function decode<T>(line: string, schema: z.ZodType<T>): T {
  const trimmed = line.replace(/\r?\n$/, '');
  if (trimmed.length + 1 > MAX_LINE_BYTES) throw new ModLineError('line too long');
  let raw: unknown;
  try {
    raw = JSON.parse(trimmed);
  } catch {
    throw new ModLineError(`not JSON: ${trimmed.slice(0, 60)}`);
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new ModLineError('not a JSON object');
  }
  assertFlat(raw as Record<string, unknown>);
  const parsed = schema.safeParse(raw);
  if (!parsed.success) throw new ModLineError(`invalid message: ${parsed.error.message}`);
  return parsed.data;
}

/**
 * Cuts a display name so it stays within MAX_NAME_CHARS characters and MAX_NAME_WIRE_BYTES
 * bytes after escaping (a non-ASCII character costs 6 bytes as \uXXXX).
 * Characters outside the Basic Multilingual Plane (emoji) are dropped: UT99 cannot render them.
 */
export function wireName(name: string): string {
  let out = '';
  let bytes = 0;
  let chars = 0;
  for (const ch of name) {
    if (ch.length > 1) continue; // astral plane
    const cost = asciiJson(ch).length - 2;
    if (chars + 1 > MAX_NAME_CHARS || bytes + cost > MAX_NAME_WIRE_BYTES) break;
    out += ch;
    bytes += cost;
    chars++;
  }
  return out;
}

/** Cuts a text to at most `maxBytes` after escaping (emoji dropped, like wireName). */
export function wireText(text: string, maxBytes: number): string {
  let out = '';
  let bytes = 0;
  for (const ch of text) {
    if (ch.length > 1) continue;
    const cost = asciiJson(ch).length - 2;
    if (bytes + cost > maxBytes) break;
    out += ch;
    bytes += cost;
  }
  return out;
}

/**
 * Splits a long text into chunks that each fit into a `say` line.
 * Splits on spaces where possible.
 */
export function splitText(text: string, maxChars = 160): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const out: string[] = [];
  let cur = '';
  for (const w of words) {
    if (w.length > maxChars) {
      if (cur) out.push(cur);
      for (let i = 0; i < w.length; i += maxChars) out.push(w.slice(i, i + maxChars));
      cur = '';
      continue;
    }
    if ((cur ? cur.length + 1 : 0) + w.length > maxChars) {
      out.push(cur);
      cur = w;
    } else cur = cur ? `${cur} ${w}` : w;
  }
  if (cur) out.push(cur);
  return out;
}

/** Splits an incoming TCP byte stream into lines. Keeps the incomplete remainder buffered. */
export class LineSplitter {
  private buffer = '';
  push(chunk: string): string[] {
    this.buffer += chunk;
    const lines = this.buffer.split('\n');
    this.buffer = lines.pop() ?? '';
    if (this.buffer.length > MAX_LINE_BYTES * 4) {
      this.buffer = '';
      throw new ModLineError('unterminated line exceeds buffer');
    }
    return lines.map((l) => l.replace(/\r$/, '')).filter((l) => l.length > 0);
  }
}
