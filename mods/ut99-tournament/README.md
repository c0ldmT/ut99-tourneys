# UT99 Tournament Mod (`UTTourney_v1`)

UnrealScript package for UT99 469f. It turns a dedicated server into a tournament server driven by the bridge
(see [`docs/protocol.md`](../../docs/protocol.md)).

> **Status:** 1v1 and team deathmatch are tested on 469f (mod 0.3.0). Mod 0.4.0 moved the tournament logic into
> `TourneyCore`. Mod 0.5.0 adds Monster Hunt (package `UTTourneyMH_v1`, tested). Mod 0.5.1 only changes the
> message when the organizer restarts a game, sets a winner or calls a match off (instead of "wins by forfeit").
> Mod 0.5.2 shows its version in the game type name (scoreboard, server browser) and in the bracket title.
> Mod 0.5.3: bot skills work as set (0–7 = Novice … Godlike; before, every bot played at most like "Skilled"),
> message when the organizer ends a Monster Hunt run.
> Mod 0.5.4: Monster Hunt lives, monster skill and weapon stay come from the tournament (before, Monster Hunt's
> own defaults applied: 10 lives, monster skill 3).
> Mod 0.5.5: Monster Hunt bots – a virtual captain gives teams without players "Attack" every 45 s (they then
> follow the map's waypoints), and the waypoint fix (tournament option, on by default) sorts the waypoints
> correctly.
> Mod 0.5.6: the waypoint fix becomes the bot helpers (same option): jump routes over JumpSpots, bots keep
> their distance from lifts and gates that turn back on contact, a 3-step unstick, and a bot debug log (server
> log only: every order, each bot's confirmation, goals, waypoints, every helper step).
> Since platform 0.9.0 the Monster Hunt bot AI enhancements (waypoint fix and bot helpers) are always on; the
> tournament option is gone (the bridge always sends `wf: true`, no change in the mod).
> Mod 0.5.7: map bug fix (movers that open only once no longer turn back on contact), bots find out what opens a
> closed gate (monster, trigger, button) and hunt key monsters instead of fearing them, route to the path point
> next to an unreachable waypoint, bots make room at lifts; log shows who made a mover turn back, objectives and key
> monster deaths.
> Mod 0.5.8: bots no longer wait in front of opening doors (only closing ones or those about to move), so
> proximity doors (MH-Trials' big doors) do not close again in front of them; the "turned back" log leaves out
> doors that change direction on purpose (TriggerControl/TriggerToggle/TriggerPound).
> Mod 0.5.9: join tokens are compared without regard to case (short codes typed in the UT console).
> Mod 0.6.0: player statistics - kills, deaths, suicides, team kills, headshots, first blood, sprees, multi kills,
> kills per weapon, time played, Monster Hunt monsters and points, per player and bot, sent to the bridge before
> the end of every game (run). Monster Hunt: the map record (best final time from the statistics) is shown in the
> HUD under the run info (`mrec` line).
> Mod 0.7.0: website bots (bot control center) - look, voice, favourite weapon and play style come from the
> website (`bcfg`/`btr`, like the ini bot settings), chat lines on occasions (start, kill, death, win, loss,
> rival kill/death) with placeholders, talkativeness and a cooldown (`bpers`/`bsay`), rivals the bot prefers as a
> target and a nemesis it hunts down when it sees no other enemy (`brv`, `GameThreatAdd`). Clan tags come as part
> of the name. Bots of the server's ini work as before.
> Mod 0.7.1: bets with Neuro - a website bot whose bet was decided since its last game may say a "bet won" or
> "bet lost" line at the start of its next game (`bbet`, placeholders `{amount}` and `{pick}`).
> Mod 0.7.2: Monster Hunt bots - a monster that takes no damage for seconds (cage, bars, wall) is left alone for a
> while and the bots go to what opens the cage; a bot without ammo switches weapons or fetches ammo.
> Mod 0.7.3: kill feed - every kill of or by a player goes to the bridge (`kf`: killer, victim, sides, weapon,
> headshot, first blood, suicide, team kill, spree, multi kill); the website shows it live on the match page.
> Mod 0.7.4: dedications (Neuro shop) - a player's approved line that website bots say when they frag the player
> or are fragged by them (`ded` after the bot lines of a match, 60% chance, the bot's chat cooldown applies).
> Mod 0.8.0: bot AI help in deathmatch and team deathmatch (`ai` in the `match` line, website setting "Bot AI help") -
> failsafe: a bot that stands still for 8 s without an enemy is sent after the nearest opponent, after 16 s it
> wanders off, without an enemy for 15 s it hunts the nearest opponent; duel mode (one on one): without an enemy for
> 4 s it hunts its opponent. Only roaming or wandering bots with freelance or attack orders; camping bots are left
> alone (duel mode: 10 s at most); the game classes are compared exactly, so later modes (CTF, ...) and Monster Hunt
> keep their own AI. Novice bots (skill 0-3) now really hunt a target set from outside (also the nemesis hunt).
> Mod 0.9.0: Unreal Dream Team game traits (`btrt` after the bot's `btr` line): start armour (25), thick skin (-10 %
> damage taken), adrenaline (30 % faster for 3 s after a kill), glass cannon (+20 % damage dealt and taken), vampire
> (15 % of the damage dealt as health, up to 100), phoenix (once per game a lethal hit leaves 50 health, announced in
> the chat). The mod's mutator is also the damage mutator; bots without game traits play as before.
> Mod 0.10.0: Dream Team behaviour traits (codes in the same `btrt` line): vulture (below 50 health it plays
> cautiously, so it retreats to health and armour), kamikaze (flak cannon as favourite weapon unless one is set, charges
> more), berserker (a little more aggressive, below 40 health it never retreats), revenant (prefers its last killer and
> hunts him when it has no enemy), bounty hunter (prefers the leader and hunts him); the hunts in deathmatch games only.
> Mod 0.10.1: bots that run back and forth or stand stuck (deathmatch games). Hunts the mod starts (AI help, nemesis,
> revenant, bounty hunter) need a path to the target and must bring the bot closer: without progress for 6 s the hunt is
> given up and no hunt from the mod follows for 15 s. With AI help: a bot that tries to move without progress jumps
> aside (3 s, 5 s), takes a detour (8 s, 14 s) and is moved to a start spot without a death (20 s); a bot that has not
> left an area of 300 units for 12 s without a fight takes a far detour (12 s, 24 s), at 36 s it is moved to a start
> spot. Every step is in the server log (`UTTourney: bot [...]`).
> Mod 0.11.0: Dream Team behaviour traits, second group (codes `sn`, `tp`, `sd`, `ic` in the `btrt` line): sniper's nest
> (sniper rifle as favourite weapon unless one is set; with it and no enemy in sight it heads for one of up to 12 high
> points with a view, found once per map, and camps there 8-14 s), team player (team games: prefers what its team mates
> attack and joins a team mate's fight within 2500 units when it has no enemy in sight), shuffle dancer (strafes more;
> in a fight it dodges to alternating sides about once a second), item controller (knows when armour, shield belts and
> damage amplifiers come back and is there in time, waits next to them). The errands only without an enemy in sight;
> the AI help does not send a bot after an opponent while it is on one.
> Mod 0.12.0: the chat lines of website bots also go to the bridge (`bs`), the website shows them in the kill feed of
> the match page.
> Mod 0.12.1: cut-off bots (AI help, deathmatch games). Three hunts in a row refused for lack of a path (about 30 s, no
> fight) and no opponent reachable from there: the bot is moved to a start spot with a path to an opponent (the first
> time none has one it stays, the next time any start spot). The area check ignores heights in the air (a bot bouncing
> on a kicker no longer leaves its area); no far detour → a near one, none → start spot 12 s later. Stuck heading for
> the same point again and again: a detour, the fourth time a start spot. A cleared enemy no longer causes
> `Accessed None` in StakeOut.
> Mod 0.13.0: skill curve instead of UT's novice switch (all game types, website setting "Skill curve", match `sc`).
> Every bot runs the full AI; its level sets speed (Novice 70 %, Average 77 %, Experienced 83 %, Skilled 90 %, from
> Adept 100 %), turn rate, field of view (100°-200°), hearing, dodging (projectiles 10 %-95 %, fighting moves 5 %-30 %,
> while running at least every 6 s-0.4 s), flinches and aim (below Adept a negative accuracy; the aim error drifts
> instead of jumping with every shot, a slight lag behind moving targets). A bot that has not seen its target for
> 0.6-1.5 s stops firing (splash weapons a little longer near the last seen spot; StakeOut -> hunting); a hit from out
> of view turns it after 0.12-0.7 s (low levels sometimes the wrong way first). No damage malus against players. The
> stock bot classes are spawned as `TourneyMale1Bot` etc. (same bot, drifting aim); other classes get everything but
> the aim. SmartStockBots: `MoveWithDodge` and `FixMinigun` are switched off at run time (log line, ini untouched).
> Mod 0.14.0: skill curve v1, tuned with the duel simulator (`pnpm --filter @tourney/api bot:sim`): the level is the
> main strength, the bot's own accuracy counts less (aim error ±19 %-35 %), low levels aim worse, turn slower (26k-100k)
> and take in a new enemy first (0.6 s Novice-0.03 s Godlike: no turning, no firing), hold fire now and then (Novice
> about 30 % of the time, none from Masterful), turn later to hits from behind (1.0-0.12 s). Dream Team values traits
> act as edges on the curve (codes in `btrt`): steady hand / patient hunter / eagle eye aim error -7/-12/-14 %,
> watchdog reacts twice as fast with +40° view and 20 % faster turning, side-stepper dodges twice as often,
> all-rounder a bit of everything. Fire holds work fully on the stock classes (`FireWeapon`); other classes stop
> firing at the next 0.1 s tick.
> Mod 0.14.1: bot class defaults for the website's look picker (decision 173). After connecting outside a game the
> bridge asks (`describe`) about every bot class of the server it has no answer for yet; the mod loads the class and
> reports mesh name, multi-skin flag, voice meta class, own voice and default skin (`model`) - the values UT's own setup
> menu works with. The bridge keeps the answers (`models.json` in its data folder, asked again when a package changes)
> and sends them to the website, so new models (War Boss, Xan Mark II, custom packs) get their skins, faces and voices
> without maintenance. Nothing changes in the game.
> Mod 0.15.0: bot errors and dodging (decision 174, tuned with the duel simulator). The curve dodges projectiles itself
> (UT's own dodge is off): a shot of its enemy it can see coming, after a reaction time (0.35 s Novice … 0.03 s
> Godlike), sometimes to the wrong side (40 % … 5 %), also in fighting moves; low levels sometimes do not lead their
> target (50 % … 0); UT's advanced tactics are kept by level (20 % … 100 %); the strafing value makes bots dodge more
> (up to +60 %). Base accuracy Novice -2.0, Adept -0.2. A bot with only a melee weapon that has not got to its enemy for
> 5 s (DM-SpaceNoxx: both out of ammo on the kickers) leaves it alone for 10 s and looks for a weapon (AI help).
> Dream Team: daredevil reacts 10 % faster, bouncer dodges 20 % more often (codes `dd`, `bo` in `btrt`).
> Mod 0.17.0: trait log and Monster Hunt objectives (decision 237). Every game trait of a website bot reports what it
> did: traits that switch on and off (vulture, berserker, revenant, bounty hunter, sniper's nest, team player, item
> controller, adrenaline, phoenix) send a `tv` line when an episode ends (start, seconds, kills in it, died) and write
> `trait <name> on/off: …` into the server log; at the end of the game (run) one `pt` line per trait with its counters
> (uses, seconds active, kills and deaths while active, values: health healed, damage prevented, extra damage dealt and
> taken, dodges, flak kills, armour) goes out with the statistics, values traits as passive lines. The counters line
> `sx` carries the monsters killed (`mk`). Monster Hunt: the map's objectives (`MonsterHuntObjective`) go to the
> bridge with their state on every change (`ob`), again after a reconnect. Nothing changes in the game.
> Also 0.17.0: the Dream Team Monster Hunt focus (decision 238). The `btrt` line carries `mf` (-2 … 2, set per bot by its
> manager since decision 239; also without traits) and `TourneyMHBotExtension` (point 10) plays it: hunters (-2) fight big monsters
> instead of fleeing and attack hostile monsters in sight within 1500 units, thorough bots (-1) the same above 60
> health within 900; brisk bots (1) ignore monsters further than 1200 units and break off a fight with one monster
> after 8 s (leave it alone for 12 s unless it comes within 350 units), sprinters (2) 600 units, 3 s, 20 s. Key
> monsters, shielded targets, waypoints, movers and unstick keep their rules; behaviour traits keep acting (a hurt
> vulture still retreats). Log lines `bot [time] <name>: focus 2 - breaks off from …`.
> Mod 0.18.0: trait catalogue v2 (decision 242). New codes in `btrt`: body `lf` light feet (+10 % speed), `ah` ammo
> hoarder, `mb` monster bane, `sw` second wind, `se` splash expert, `rn` regeneration, `ts` titan slayer, `jg` juggernaut,
> `ol` overload, `dr` deemer dream, `rw` rewind; behaviour `sv` scavenger and `hh` health hound (errands in DM/TDM like
> the item controller), `pf` pathfinder, `ca` counter-attacker, `as` assassin, `wn` warden (MH), `hm` hivemind (team
> games), `mw` monster whisperer (MH); values `cb` cold blood and `wm` weapon master set a run-time aim edge on the skill
> curve (`TourneySkillCurve.SetRunAim`, aim errors x0.7 below 50 health / with the favourite weapon). Bouncer: no
> permanent `jumpy` any more, react 0.9 and dodge 1.6. Speed is always set from the default ground speed (light feet,
> juggernaut, adrenaline, pathfinder multiply). Every new trait reports to the trait log of 0.17.0 (`pt`, cold blood and
> second wind as episodes `tv`).

> Mod 0.19.0: measures of every bot (decision 257, plan Season 3 P2.1), sent with the statistics before `pse`: `pm`
> (weapon switches, in a fight, the time from a fight switch to the next shot, seconds in a fight and with the enforcer,
> retreat episodes by the health at their start and how they ended, power items and kegs taken and how long they had
> waited since their respawn) and `pu` (suicides by damage type: falls, kill zones, own weapons). Counted every frame
> (switches - not the translocator or an impact jump; shots: the weapon in a firing state, the rocket launcher from its
> loading on) and once a second (fights, retreats: state `Retreating`, kept over falls and hits; items). No change to how
> bots play.

> Mod 0.19.1: base AI by level on the skill curve (decision 258, plan Season 3 P2.2). New rows in `TourneySkillCurve`:
> `TSafe` (chance, rolled every 2 s, that a bot keeps the safety distances of splash weapons: rocket 400, flak secondary
> 450, shock secondary/combo 400, ripper secondary 300, bio 300, redeemer 1500 - flak, shock, ripper fire their primary,
> the others give way to the best safe weapon), `TSwitchGap` (in a fight another weapon must rate this much better than
> the one in hand; UT adds 0.21 already), `TAmmoCare` (chance it takes another weapon before its last shot), `TPitPush`
> (share of a hit's push sideways it takes when there is no floor within 900 below a point 160 ahead - less falls into
> pits and space), `TItemAhead`/`TItemPlan` (seconds before a power item is back it heads there, chance per look; a weak
> item controller for bots without the trait). The tournament's bot classes pick their weapon through
> `TourneySkillCurve.BotSwitch` (Bot.SwitchToBestWeapon with these rules). `pm` gets `es` (switches from a living enemy
> to another one). Only with the skill curve on.

> Mod 0.19.2: trait rework (decision 259, plan Season 3 P2.3, by the season 2 data). Light feet sprints (+12 %) only on
> the way to items (roaming without an enemy, not camping) and in `Retreating`, in a fight normal speed (trait log: a
> counter, seconds of sprint). Sniper's nest only with the sniper rifle and a hitscan weapon in hand (sniper, shock
> rifle, minigun), 5 s + 1 s per 300 units to get there, 5-9 s in the nest with the sniper rifle in hand, a hit (not by
> a team mate) on the way or in the nest ends it (no nest for 30 s), it leaves the nest when the weapon in hand is no
> hitscan weapon any more. Assassin no longer prefers hurt enemies (only +25 % from
> behind). Stronger: thick skin -15 % (was -10 %), regeneration after 3 s (was 4 s), counter-attacker 5 s (was 3 s),
> health hound below 85 health (was 70), team player joins fights within 3500 (was 2500). Weaker: overload every 6th
> kill (was 5th), vampire 11 % (was 15 %), weapon master aim x0.8 (was x0.7).

> Mod 0.20.0: Dream Team prestige (decision 261, plan Season 3 P3). New line `bprs` after `btrt` (`p`: one digit 0-3
> per stat: aim, react, dodge, view, tough, fire, armour, sprint, ammo). Aim error -3 %, reaction -6 %, dodges +8 %,
> view +4 degrees and turning +5 % a point as edges on the skill curve (only with the curve on, like the values
> traits); damage dealt +3 % and taken -3 % a point in the damage mutator (after armour, a share rounds by chance);
> +5 armour a point at every spawn (thigh pads, together with starter armour, at most 50); +5 % speed a point on the
> way to items and on the retreat (like light feet); ammo +15 % a point from pickups and on the start weapon (like the
> ammo hoarder). Bots with prestige only count as bots with game traits. No trait log lines for prestige (the website
> keeps the points per game).

> Mod 0.21.0: signatures of library bots (decision 272, plan Season 3 P4). New line `bsig` after `bprs` (`s`: code
> letter and level, `w` weapon class name, `m` map). Weapon: damage +15 % / +25 % with that weapon in hand; marksman:
> aim error -20 % / -30 % with the sniper rifle or the enforcer (run-time aim edge); streak: damage +35 % / +50 % from
> 3 kills without dying; multi: damage +50 % / +75 % less than 3 s after a kill; tough: damage taken -10 % / -20 %
> below 40 health; opener: damage +35 % / +50 % for 8 s after a spawn; home: aim error and reaction -10 % / -15 % on
> its map (curve edges). Marksman and home act on the skill curve (only with the curve on, like prestige); the
> weapon one counts the weapon in hand when the damage lands. Bots with a signature only count as bots with game traits.
> No trait log lines yet.

> Mod 0.22.0: Dream Team traits of wave 1 (decision 276, plan Season 3 P5) - new `btrt` codes. Values: `ch` cool head
> (aim error -15 % for 6 s after a spawn), `qd` quick draw (aim error -20 % from a new enemy until 1.5 s after its
> reaction, TourneySkillCurve), `mo` momentum (aim error -12 % a kill of this life, at most 3). Body: `sg` spawn guard
> (damage taken -50 % for 2 s after a spawn), `cl` clutch (while its side is behind - 1v1 / free for all by 2 frags,
> team games by 3: damage +20 %, aim error -20 %), `an` arsenal (a full flak cannon or rocket launcher in turns at every
> spawn, once per life the weapon in hand back to half its ammo when it runs dry). Behaviour: `fh` fast hands (in a
> fight another weapon with 2 shots left), `qm` quartermaster (below a quarter of the ammo in every good weapon and no
> enemy in sight it runs 12 % faster to ammo or a weapon; ammo pickups +25 %), `td` trigger discipline (in a fight a
> switch only to a weapon rating 0.3 better and at most every 3 s, the safety distances of splash weapons always).
> Quick draw, fast hands and trigger discipline act through the skill curve (only with the curve on). Trait log ids
> 44-52 (episodes: cool head, clutch, momentum on 3 kills, quartermaster runs; counters: quick draw windows and kills
> in them, spawn guard damage prevented, fast hands switches and kills within 3 s, trigger discipline weapons kept and
> unsafe modes skipped, arsenal refills and kills with the spawn weapon). The health hound and scavenger log their
> errands by kind now; a goal errand (scavenger, health hound, quartermaster) ends at the bot's death.

> Mod 0.23.0: Dream Team traits of wave 2 (decision 278, plan Season 3 P5) - new `btrt` codes. Values: `hs` hitscan
> sniper (aim error -15 % for instant hit shots - shock beam, sniper rifle, enforcer, minigun; TourneySkillCurve). Body:
> `ea` escape artist (on the retreat below 40 health 15 % faster, dodges x1.3), `cq` close quarters (damage +15 %
> within 400 units), `ps` power surge (damage +20 % for 10 s after an amplifier, a shield belt, body armour or the keg),
> `ls` last stand (once per life a hit that leaves it below 30 health: 4 s aim error x0.5 and damage taken x0.7).
> Behaviour: `br` belt runner (belts, armour and the keg from 12 s before they are back and when they lie there, 12 %
> faster on the way while no enemy is around), `ff` focus fire (team games: every bot of its team prefers an enemy a
> team mate hit within 2 s, +5 % damage on him). The power item list takes kegs now (only the belt runner goes for
> them; at most 16 other items as before). Hitscan sniper and last stand's aim act through the skill curve. Trait log
> ids 53-59 (episodes: belt runner runs with items taken, escape artist, power surge with extra damage, last stand with
> damage prevented; counters: close quarters hits and extra damage, hitscan sniper seconds with an instant hit weapon,
> focus fire focused hits, extra damage and kills).

> Mod 0.27.0: the weapon held and monster looks on the live map (decisions 353, 354) - every `pp` line carries the
> weapon held (`w`, before only while firing), and before a monster class's first `mp` line (again every 30 s and in
> each game or run) an `ml` line says how it looks: mesh, skin, multi skins, draw scale. The website shows the weapon
> of the player the 3D camera follows and in every player's hand, and the monsters with their models.

> Mod 0.28.0: ammo and traits for the live map (decisions 361, 362) - the `st` line carries the ammo of the weapon
> held (`am`, -1 without), and a new `ts` line says when an episode of a Dream Team trait begins (its end is the `tv`
> line as before). The website shows health, armour, ammo, powerups and the traits active now of the player the 3D
> camera follows.

> Mod 0.29.0: hits on the live map (decision 381) - every `pp` line of a pawn that lost health or armour since its line
> of the sample before carries `d`, the amount (nothing in the first sample of a life; a pickup in between counts
> against it). The website shows the hits as numbers rising over the players' heads, live and in replays.

> Mod 0.30.0: items on the live map (decision 388) - the tracker lists the level's items once a game (run) and sends an
> `it` line when one goes away (taken, respawns later) or comes back: its location and the tenths of a second until it is
> back (real time; 0 there, -1 gone for good), and every 5 s those that are away again. The website fades taken items
> in 2D (power items with a ring and the seconds until they are back), hides them in 3D, where the items now show with
> UT's pickup meshes.
> Mod 0.31.0: Neuro Brawl (decision 396) - a free for all of up to 32 bots (the `match` line's `ffa`, every bot its own
> numbered side; 32 bots and 32 bot configurations instead of 10 and 16) and the game type `TournamentLMS` (last man
> standing: the frag limit is the lives; `travel` carries the game class `gc`). Lines `rk` (final standing) and `lo` (a
> bot is out). Build the Monster Hunt
> package again (the core changed).
> Mod 0.32.0: single shots on the live map (decision 418) - the shock rifle (also InstaGib's) and the sniper rifle fire
> once per fire animation, however long the trigger is held. The tracker watches the weapon's animation every tick (a
> fire animation that begins or starts over is a shot), counts the shots between two samples and sends them in the `pp`
> line (`sh`, with the last shot's hit point along the weapon's aim). The website draws one short beam per shot instead
> of a beam as long as the trigger is held. Build the Monster Hunt package again (the core changed).

> Mod 0.28.1: monsters with a look of their own on the live map (decision 367) - a monster the mapper gave its own skin,
> size or mesh (like a boss three times as big) gets an `ml` line of its own with `l` (1-31), and its `mp` lines carry
> that `l`; the first look of a class seen has none. Before, every monster showed its class's defaults.

> Mod 0.26.0: lifts and doors on the live map (decision 349) - while the live map is on, the tracker sends the movers
> whose position or rotation changed (`mv`, at most 24 a sample, taking turns), and every 5 s those away from their
> first key. Nothing else of the mod changed.

> Mod 0.25.0: shots on the live map (decision 347) - while the live map is on, a firing player or bot's `pp` line
> also carries its weapon (`w`) and, with an instant hit weapon or the pulse gun's beam, where its aim hits (`hx hy hz`,
> traced like the weapons); flying projectiles go out in `pj` lines (at most 16 a sample, the big ones first). Nothing
> else of the mod changed.

> Mod 0.24.0: live map (experimental, decision 341) - while the website's setting is on, the bridge sends `spec`
> (`hz` 1-10) with every snapshot and the new `TourneyTracker` sends the position of every player and bot of the game
> in progress (`pp`: position, view, velocity, flags) that many times a second, in Monster Hunt also up to 24 monsters
> (`mp`, those with an enemy and bosses first) every second sample. Without the line (setting off, older bridge)
> nothing of it runs. Nothing else of the mod changed.

## Classes

| Class | Role |
|---|---|
| `TourneyCore` | The tournament logic (server only, one per level): bridge messages, token login, roles, ready check, countdown, bots, score, end of game, travel, soft pause, score restore, votes, commands, HUD state. A side can have several players and bots |
| `TournamentDM` | Game type (extends `Botpack.DeathMatchPlus`), 1v1: spawns the core and forwards the engine events (login, logout, timer, end of game) |
| `TourneyCoreTDM` | Core for team games: puts players and bots into the red/blue team, team scores |
| `TournamentTDM` | Team deathmatch (extends `TournamentDM`): red = side a, blue = side b; team scores, friendly fire, team skins, end of game and bot attitude taken over from `TeamGamePlus`; teams come from the access list |
| `TournamentLMS` | Mod 0.31.0, last man standing for the Neuro Brawl (extends `Botpack.LastManStanding`): forwards like `TournamentDM`, its own end check (no aggressiveness boost at each kill, ends only while the tournament game is live) |
| `TourneyCoreMH` (package `UTTourneyMH_v1`) | Core for the Monster Hunt time race: the running team are the hunters, run clock without pauses, deaths of the team (bots included), time limit, `rp`/`runend` to the bridge, race state for the HUD |
| `TourneyMHBotExtension` (package `UTTourneyMH_v1`) | Monster Hunt's bot extension with the bot AI enhancements that fix bot behaviour in Monster Hunt (sorted waypoints, jump routes, movers, closed doors, unstick); always on |
| `TournamentMH` (package `UTTourneyMH_v1`) | Game type (extends `MonsterHunt.MonsterHunt`, Monster Hunt 613): spawns the core and forwards the engine events like `TournamentDM`; hunters only, counts deaths (`Killed`) |
| `BridgeLink` | `TcpLink` client to the bridge, line buffering, heartbeat |
| `TourneyMsg` | Flat JSON line parser/writer |
| `TourneyMutator` | Console `mutate tourney <cmd>` (fallback for chat commands) |
| `TourneyChatListener` | Server-only listener for chat commands `!ready !vote !bracket !standings !help` (also from spectators) |
| `TournamentConfig` | Ini settings (bridge host/port/key) and a cache that survives map changes |
| `TourneyGRI` | Tournament state replicated to all clients (phase, match, scores, ready, bracket, standings, vote maps) |
| `TourneyClient` | One per player, client side a HUD mutator: banner, ready/vote panels, bracket, standings, follow hint; opens the vote window; carries the calls between client and server |
| `TourneyVoteWindow`, `TourneyVoteClient` | UWindow map vote dialog (click up to 3 maps, then "Vote") |
| `TourneyTracker` | Mod 0.24.0, live map (experimental): positions of players, bots and monsters a few times a second, only while the bridge asks for them (`spec`); since 0.25.0 also shots (weapon, aim of instant hits, projectiles), since 0.26.0 movers, since 0.27.0 the weapon held and monster looks (`ml`), since 0.28.1 single monsters' own looks, since 0.29.0 hits (`d`), since 0.30.0 items (`it`) |

**Clients download the package** (it is in `ServerPackages`; the bridge adds it to `Tourney.ini`). Clients
whose HUD did not register get the old text versions (progress messages, console). The HUD is drawn only while
the scoreboard (F1) is closed; with `togglehud` hidden it is not drawn at all.

### In-game commands

| Command | Who | What |
|---|---|---|
| `!ready` / FIRE | match players | ready during the ready check |
| `!vote 2 1 3`, `!v 2 1 3` | match players | vote by number (best first); `!vote` alone opens the vote window |
| `!bracket` | everybody | show/hide the bracket (shown automatically in the lobby, between games and at the end) |
| `!standings` | everybody | show/hide the standings |
| `!follow`, `!follow <name>`, `!follow off` | spectators | follow side A/B (toggle), a player by name prefix, or free camera |
| `!fp` | spectators | switch between first and third person while following |
| `!start` | team captains | during the ready check (after 60 s): play now, bots fill missing places; also in team chat |
| `!help` | everybody | list of commands |

All of them also work from the console as `mutate tourney <command>` (e.g. `mutate tourney bracket`, bindable to
a key: `set input F6 mutate tourney bracket`). Spectators follow side A automatically at the start of every game,
in first person by default.

## Build

```sh
./build.sh /path/to/UnrealTournament          # Linux
.\build.ps1 -UT "C:\UnrealTournament"         # Windows (PowerShell)
```

The script copies `Classes/` to `<UT>/UTTourney_v1/Classes`, creates `TourneyMake.ini` (a copy of your
`UnrealTournament.ini` with `EditPackages=UTTourney_v1` added) and runs `ucc make` with it. Your own ini is not
changed. Result: `UTTourney_v1.u` next to the ucc binary.

If `MonsterHunt.u` (Monster Hunt 613) is in the `System` folder, the script also builds the Monster Hunt package
from `MH/Classes/` (`EditPackages=MonsterHunt` and `EditPackages=UTTourneyMH_v1` are added after
`UTTourney_v1`). Result: `UTTourneyMH_v1.u`. It runs on the server only: clients do not download it (they need
`UTTourney_v1` and `MonsterHunt`, which the bridge puts into `ServerPackages`).

If `ucc make ini=TourneyMake.ini` is not accepted by your build, add `EditPackages=UTTourney_v1` to the
`[Editor.EditorEngine]` section of `UnrealTournament.ini` by hand and run `ucc make`.

## Manual server setup (until the bridge starts the server itself, milestone 4)

1. Add to the server ini (`UnrealTournament.ini` or the ini you start the server with):

   ```ini
   [UTTourney_v1.TournamentConfig]
   BridgeHost=127.0.0.1
   BridgePort=7790
   SharedKey=change-me-please      ; same value as mod.sharedKey in bridge.json

   [UTTourney_v1.TournamentDM]
   MaxPlayers=4
   ```

   and add the package to the downloads (the bridge does this itself when it manages the server):

   ```ini
   [Engine.GameEngine]
   ServerPackages=UTTourney_v1
   ```

2. Start the bridge (see `apps/bridge/README.md`):

   ```sh
   node apps/bridge/dist/cli.js run -c bridge.json -t tournament.json
   ```

3. Start the server on any DM map with the tournament game type:

   ```sh
   cd <UT>/System && ./ucc-bin-amd64 server "DM-Deck16][?game=UTTourney_v1.TournamentDM" -log
   ```

4. Players join from the console with their token from `tournament.json`:

   ```
   open <server-ip>:7777?tk=mario-token-1
   ```

Log lines of the mod are tagged `UTTourney`.

## First test checklist

Work through these in order and note what happens. Each item names what to look for.

| # | Check | Expected |
|---|---|---|
| 1 | `ucc make` | `UTTourney_v1.u` is built without errors (please send the full output if not) |
| 2 | Server start | Log shows `connected to bridge`, bridge log shows `mod connected ... level DM-...` |
| 3 | Join without token | Rejected with the tournament message |
| 4 | Join with token | Bridge logs `<name> checked in`; you are a spectator in the lobby |
| 5 | All players checked in | Bridge: `The tournament starts now!`, match players get the vote list |
| 6 | Map vote | A vote panel in the middle of the screen (maps, seconds left, your vote). `!vote 2 1 3` or `!v 2 1 3` (console fallback: `mutate tourney vote 2 1 3`), also as a spectator; the bridge log shows `vote from <name>`; after both votes the server changes map. Right after a game the scoreboard closes by itself so the panel is visible |
| 7 | **Token after map change** | Players come back automatically after the travel. Does `?tk=` survive the travel? If players are rejected, report it (the address fallback should catch it) |
| 8 | Ready check | Match players are held (invisible, cannot move), see "Press FIRE or type !ready" |
| 9 | Ready | FIRE or `!ready` → countdown with announcer, both spawn together |
| 10 | Bot side | Bot spawns with the configured name and plays. Server log: `UTTourney: spawned bot <name> ...`; if it vanishes: `bot for side ... is missing, spawning it again` |
| 11 | Spectators | Everybody else is a spectator and can watch |
| 12 | Frag limit / time limit | Bridge logs `wins game 1 (20:13)`, next match is called |
| 13 | Tie at time limit | Overtime, next frag wins, bridge records `suddenDeath` |
| 14 | **Disconnect during a game** | Game holds both players, clock stops; on return the score is restored and both respawn normally (HUD, weapons, can shoot). The bot keeps playing after the resume. Without return the bridge forfeits after the grace period |
| 14b | **Reconnect limit** | With `maxReconnects` 2 (default): after the 2nd return a big warning "LAST WARNING" appears; the 3rd disconnect forfeits the match immediately |
| 15 | Long names / umlauts | Names show correctly; no `line too long` warnings in the bridge log |
| 16 | `!bracket`, `!standings` | Text bracket in the console; standings in the middle of the screen for 10 s and in the console |
| 17 | End of the tournament | Scoreboard closes, final standings in the middle of the screen with a 30 s countdown; then the bridge stops the server and exits |
| 18 | **HUD download** | Joining shows the package download once (a few hundred KB). Server log: no errors from `TourneyClient`/`TourneyGRI` |
| 19 | **Banner** | During ready, countdown and the game: names, score, match id, Bo and map at the top centre |
| 20 | **Ready panel** | Both names with READY / not ready, the hint and the seconds left; no more progress-message text for you |
| 21 | **Vote window** | When your vote starts a window opens with the mouse cursor (like the Esc menu; it waits while you are typing). Click up to 3 maps (numbers appear), "Vote" closes it and your vote is shown in the panel. Esc closes it without voting and gives the controls back; `!vote` opens it again. Spectators see the panel only |
| 22 | **Bracket** | In the lobby, between games and at the end the bracket is drawn (winners, losers, grand final, scores, live match in green). `!bracket` hides/shows it, also during a game (20 s) |
| 23 | **Standings** | `!standings` (12 s); at the end next to the bracket with the shutdown countdown |
| 24 | **Follow** | As spectator at game start you look through side A's eyes. FIRE switches players and stays in first person; `!fp` toggles, `!follow Mario`, `!follow off` |
| 25 | **Map change** | After several games and map changes no `Failed to garbage collect` or `Accessed None` in the client log (`UnrealTournament.log`) |
| 26 | **SmartStockBots** (optional, see below) | Server log at start: SmartStockBots loaded; bots dodge, translocate and combo visibly better; before the countdown and during a pause the bot stays invisible and does not move |
| 27 | **Website bots** (mod 0.7.0) | A bot from the control center has the skin, face and voice set there (team colours in team games) and plays as set (e.g. a camper stays put, "jumpy" jumps a lot). With talkativeness 100 it greets at the start, comments kills/deaths and the end; lines with `{victim}` etc. show the names. A nemesis comes looking for its target when it has no other enemy; server log without `Accessed None` |
| 28 | **Bet lines** (mod 0.7.1) | A website bot with a "Bet won"/"Bet lost" line and talkativeness 100 that won or lost a bet with Neuro says it at the start of its next game, with amount and the backed name |

### Team deathmatch (2on2, 3on3, 5on5)

Create a team tournament on the website (mode "2 on 2", bracket of 4), make two teams with at least one human
each; empty places and bracket slots are filled with bots. With two clients a 2on2 of "you + bot vs. friend +
bot" is enough to see everything.

| # | Check | Expected |
|---|---|---|
| 27 | Server start | Server log: `game=UTTourney_v1.TournamentTDM`, no errors from `TournamentTDM` |
| 28 | Check-in | Bridge: `<name> (<team>) checked in`; check-in ends as soon as every team has its starters here (or after the check-in time; a team with nobody here becomes a bot team) |
| 29 | Map vote | Every member of both teams gets the vote window; the vote closes when all have voted |
| 30 | Line-up | After the travel the players of the line-up are held as players, substitutes join as spectators. Bridge log: `line-up <team>: ...` |
| 31 | Ready panel | Team names in red/blue, "x/y ready" per team, READY when a team is ready; your own hint |
| 32 | Captain start | With a team mate missing: after 60 s the captain gets "type !start"; `!start` (also in team chat, Y) → countdown, a bot takes the free place |
| 33 | Game | Red/blue skins, team HUD and team scoreboard (F1), score at the top = team score; the game ends at the frag limit as team score; with friendly fire 0 % team mates take no damage |
| 34 | Disconnect | No pause. After 20 s a bot joins your team (`... plays for <name>`); when you reconnect the bot leaves and you play again with your score |
| 35 | Tie / end | Tie at the time limit → overtime, next frag wins; the bridge records the team scores |

### Monster Hunt time race (mod 0.5.0)

Needs Monster Hunt 613 and `UTTourneyMH_v1.u` on the server. Create a tournament with game "Monster Hunt (time
race)", mode 2on2, a bracket of 4 and two or three `MH-` maps; a short time limit per run (e.g. 3 minutes) makes
the test quicker. "You + bot" against a bot team is enough.

| # | Check | Expected |
|---|---|---|
| 36 | Server start | Server log: `game=UTTourneyMH_v1.TournamentMH`, no errors from `TournamentMH`/`TourneyCoreMH`; the bridge's ini check accepts `MonsterHunt.u` and `UTTourneyMH_v1.u` |
| 37 | Map vote | As in team games; the bridge says `Map: MH-... <team> runs first, then <team>` |
| 38 | Run 1 | Only the running team plays (Monster Hunt hunters), the other team joins as spectators and follows the runners. Ready panel: the watching team shows "watching" |
| 39 | HUD | Top: `Run 1/2: <team>  m:ss.t` (with penalty), below raw time, deaths x penalty, limit; Monster Hunt's own HUD and scoreboard otherwise |
| 40 | Deaths | Every death (yours and the bot's) adds the penalty to the time in the banner; monsters dying do not |
| 41 | Exit | At the exit: `Exit reached: ...` and the end screen; the website shows the run in "Run times" |
| 42 | Run 2 | The same map loads again for the other team; the banner shows "Time to beat: <team> m:ss.t" |
| 43 | Time limit | A run that does not reach the exit ends at the limit (`Run over: ...`); the website shows it as not finished; a team at the exit beats it |
| 44 | Pause | `pause` from the website during a run: the run clock stops and continues on resume |
| 45 | Lives | "Unlimited" in the form: nobody is ever "lost"; with a number, hunters are out after that many deaths and a team with everybody out has not reached the exit. Server log: `Monster Hunt: lives 0 (0 = unlimited), monster skill 5` |
| 46 | Bots | Bot-only team: server log `virtual captain: Attack for N bots, every 45 s`; the bots head through the map instead of wandering. With the waypoint fix: `bot waypoints (sorted): 1 2 3 ...` at every level start; also together with SmartStockBots |
| 47 | Bot helpers | Bot-only Monster Hunt run, then `grep "UTTourney: bot" Tourney.log`: per order `order: Attack -> NAME` and a second later `ack: NAME follows Attack, ...`; at the level start `mover ... turns back on contact` and `movers watched: N, lifts: L`; then `goal waypoint N`, `waypoint N reached`, and per helper step `waits at ...`/`goes on`, `stuck ... jumps`/`detour`/`penalty-free respawn`, `only with a jump (JumpSpot)`. Nothing of it appears in the game or console. MH-Trials: the bots cross the lava after the rock (waypoints 7–10) instead of running to the start gate; MH-NaliVillage][: no endless lift loop; MH-Canyon: the bots wait in front of the castle bars until all have opened |
| 48 | Bot helpers 2 | Level start: `map fix: MoverN ... it no longer turns back` (MH-Canyon: Mover9–16, MH-Trials: gateway, beams, final bars) and `key monster: ...` (MH-NaliVillage][: both titans). During the run: `stuck at closed MoverN (tag) ..., opened by: ... -> hunts/goes to/bumps X` and `errand for MoverN ends, ...`; `no route to waypoint N itself, goes via ...`; `makes room at lift ...`; `mover ... turned back ..., nearest pawn ...`; `objective active/completed: ...`; `key monster dead: ...`. MH-Canyon: the castle bars always open; MH-NaliVillage][: the bots kill the second titan; MH-Trials: the bots reach waypoint 10 or the trigger next to it |
| 49 | Statistics | Play a game (or Monster Hunt run) to the end. Tournament page → Events (admin): a `match.playerStats` line right before the game's result with every player and bot and their kills (Monster Hunt: monsters, `12M`). Bridge log without `player statistics ... of ... players arrived` warnings |
| 50 | Map record in the HUD | Monster Hunt tournament with statistics: the run banner at the top shows a third line `Map record: none yet - reach the exit to set it` on a fresh database. Finish a run: the bridge says `New map record on MAP: m:ss.s by TEAM` and the HUD shows it at once; the second run of the game shows `Map record: m:ss.s by TEAM`. A tournament with statistics switched off shows `(this tournament does not count)` and never announces a record. The record also appears on the statistics page (Records → maps) |
| 51 | Caged targets and ammo (mod 0.7.2) | Bot-only Monster Hunt run on MH-NaliVillage][ or MH-Forbidden, then `grep "UTTourney: bot" Tourney.log`: `target X takes no damage (in the way: ...), bots leave it for now` and, with a mover in the way, `target X behind MoverN (tag) ..., opened by: ...`; later `target X is free (MoverN moves)`/`takes damage`/`is tried again`. The bots no longer shoot at the cage for minutes. A bot with an empty weapon: `no ammo for ..., switches to ...`, with no ammo at all `no weapon with ammo left, fetches ...` and `has ammo again` |
| 52 | **Kill feed** (mod 0.7.3) | During a game the match page on the website shows every kill within a second or two: killer and victim in their side's colour, weapon, "HS" for a headshot, "First Blood", sprees ("Killing Spree" at 5) and multi kills ("Double Kill"), suicides and team kills; the live score above it and in the banner of the tournament list. Monster Hunt: kills of monsters and deaths by monsters. Bridge log without `kf` parse errors |
| 53 | **Dedication** (mod 0.7.4) | Buy the dedication in the Neuro shop with both lines, approve it (Shop → Manage), start a tournament with you and website bots that talk. When a bot frags you it says your kill line now and then (`{victim}` = you), when you frag one it says your death line; other kills keep the bots' own lines. Bridge log without `ded` parse errors |
| 54 | **Bot AI help** (mod 0.8.0) | Settings → "Bot AI help" on "Failsafe and duel mode". 1v1 bot-only tournament on maps where bots used to stand still (and a small one like DM-Tempest): the bots look for each other, a game with 10 frags ends in about 4-6 minutes, no bot stands in one place for long. 2on2 bot-only: normal play, a bot that stops moving gets going within ~10 s. Monster Hunt run: bots behave as before. Setting "Off": behaviour as in 0.7.4. Server log without `Accessed None` from `AntiIdle` |
| 55 | **Dream Team game traits** (mod 0.9.0) | Test instance with Dream Team on: give a roster bot a body trait (Packs → craft, My team → add trait), enter it in a Dream Team 1v1 with a real server. Start armour: the bot spawns with 25 armour (spectate: armour in the HUD of the bot view). Phoenix: the first lethal hit of a game leaves it alive, chat `[TAG]Name rises from the ashes!`, server log `game trait phoenix: ... survives`; the second hit kills. Glass cannon/thick skin/vampire: compare damage numbers with `stat` or by feel (a glass cannon bot dies faster, a vampire recovers health). Adrenaline: visibly faster for a few seconds after a frag. Bots without traits and normal tournaments behave as in 0.8.0; server log without `Accessed None` |
| 56 | **Dream Team behaviour traits** (mod 0.10.0) | Dream Team 1v1 or 2on2 with a real server and roster bots with behaviour traits. Revenant: after it was fragged it goes after its killer (spectate it). Bounty hunter: goes after the player or bot with the most frags. Kamikaze without a favourite weapon: picks up and uses the flak cannon, charges. Vulture: below 50 health it runs for health or armour instead of fighting on; berserker: keeps fighting when low. Monster Hunt: no hunts, the rest works. Bots without traits as in 0.9.0; server log without `Accessed None` |
| 57 | **Running on the spot, stuck bots** (mod 0.10.1) | Bot AI help on. Bot-only 1v1 and 2on2 on DM-Curse][ (and maps where bots stood under stairs or ran back and forth), a few games. No bot runs back and forth or stands in one place for more than ~15 s without a fight. `grep "UTTourney: bot" Tourney.log`: lines like `hunt of X without progress for 6 s ..., given up for 15 s`, `no path to X, no hunt for 10 s`, `stuck for 3 s ...: jumps aside`, `detour via PathNodeN`, `has not left (x,y,z) (300 units) for 12 s ...`, `moves again after ...`, rarely `moved to PlayerStartN (no death counted)`. Bots camping on purpose (sniper bots) are left alone; fights in a small room are not touched. Server log without `Accessed None` |
| 58 | **Dream Team behaviour traits, group 2** (mod 0.11.0) | Dream Team games with a real server, roster bots with the new traits. Sniper's nest (DM-Deck16][, DM-Morpheus or another map with heights): the bot picks up the sniper rifle, goes up and camps there for a while (server log `sniper nests on this map: N`, `heads for the sniper's nest PathNodeN`, `... reached, camps`). Team player (2on2 or larger): two bots of a side attack the same opponent, `team player joins X's fight against Y`. Shuffle dancer: dodges left and right in fights (spectate it). Item controller (DM-Deck16][ or a map with shield belt/UDamage): `power items on this map: N`, it heads for the item before it is back (`item controller heads for ..., back in N s`) and waits next to it (`waits N s at ...`). Bots without these traits as in 0.10.1; server log without `Accessed None` |
| 59 | **Bot chat in the kill feed** (mod 0.12.0) | A game with talking website bots (Bots → personality with lines, talkativeness high; Dream Team bots: My team → Look & lines). On the match page the bots' lines appear in the kill feed between the kills (name in its side's colour, the line in quotes). Bridge log without `bad line` for `bs` |
| 60 | **Cut-off bots** (mod 0.12.1) | Bot AI help on. Bot-only 1v1 on DM-SpaceNoxx (upper ring, kickers), a few games. No bot stays on the ring or on a kicker for more than ~40 s without a fight. `grep "UTTourney: bot" Tourney.log`: `no path to X (N in a row)`, then `no path to any opponent (3 hunts in a row) at ..., moved to PlayerStartN (no death counted)` (or `..., stays` once); bouncing bots get `has not left ... for 12 s`. Other maps (DM-Curse][, DM-Deck16][) as in test 57. Server log without `Accessed None` (no more `StakeOut.ContinueStakeOut` / `RelativeStrength`) |
| 61 | **Skill curve** (mod 0.13.0) | Settings → Bot AI help → "Skill curve" on. Bot-only 1v1s at Novice, Skilled, Adept and Godlike (DM-Deck16][, DM-Curse][), one Monster Hunt run. Server log: `skill curve True`, with SmartStockBots `SmartStockBots: MoveWithDodge False (was True), FixMinigun False (was True)`; `spawned bot ... class TourneyMale1Bot` (stock classes). Spectate in first person: Novice clearly slower than before (70 %), Skilled almost full speed; low levels dodge now and then (also forward while running), high levels often. Minigun and pulse gun swing smoothly past the target instead of jittering. A bot that loses sight stops firing after about a second (`has not seen X for N s, stops firing at ..., hunts`); shot from behind it turns round (`hit from out of view by X, turns to it`). Setting off: `skill curve False`, bots as in 0.12.1 (stock classes, SmartStockBots values back). Server log without `Accessed None` |
| 62 | **Skill curve v1 and trait edges** (mod 0.14.0) | Skill curve on. Bot-only 1v1s Novice vs Skilled and Adept vs Godlike (DM-Deck16][): Novice clearly turns slower, pauses a moment before it turns to a new enemy and stops firing now and then; Godlike unchanged (fires at once, no pauses). Skilled with accuracy 100 (control center) vs Masterful with accuracy 0: Masterful should win most games. Dream Team game with a bot with eagle eye and one with watchdog: no script errors; the watchdog bot turns quickly to hits from behind. Impact hammer still charges and fires (no fire pause with melee weapons), shock combos still work. Server log without `Accessed None` |
| 63 | **Bot class defaults** (mod 0.14.1) | Bridge and website updated, then start any tournament (or the lobby) once. Bridge log: no `bad line` / `unknown bridge message describe`; the bridge's data folder has `models.json` with War Boss, Xan Mark II and Skaarj Hybrid. Control center → Bots → new bot: War Boss and Xan Mark II no longer show the "unknown model" hint and offer the skins and voices UT's own bot setup shows for them; Skaarj Hybrid still offers Arena Warrior / Cyborg Trooper / Pit Fighter. Next server start: `models.json` stays unchanged (not asked again). Server log without `Accessed None` |
| 64 | **Bot errors and dodging** (mod 0.15.0) | Skill curve on, AI help on. Bot-only 1v1s Novice vs Skilled with rocket launcher and pulse gun (DM-Deck16][): the Novice dodges rockets late or to the wrong side now and then and does not always lead; Godlike dodges cleanly and leads. A bot with strafing 100 (control center) dodges visibly more than one with 0. DM-SpaceNoxx 1v1 until both are out of ammo: log `only a melee weapon, has not got to X for 5 s ..., leaves it for 10 s and looks for a weapon`, the bots leave the kickers. Impact hammer fights at close range still happen (no log while they hit each other). Dream Team bot with daredevil or bouncer: no script errors. Server log without `Accessed None`; Pi load in a 4-bot game as before |
| 65 | **Live data** (mod 0.16.0) | Bridge and website updated. 1) 1v1 you against a website bot (DM-Deck16][): the match page shows both players' health and armour bars, weapon, AMP with seconds while one has the damage amplifier, GÜRTEL/BELT with the shield belt, your ping; with you in the game the chip "state 20 s delayed" and health, items and bot thoughts arrive about 20 s late, kills at once. Take the amp, the shield belt, body armour and the big keg: one feed line each ("takes Damage Amp"); walk over the keg with full health: no line. Kills show "x health left · y m" and "Amp" when amplified. 2) Bot-only TDM 3on3 or 5on5: everything live (no chip), one row per player, team sum, bot thoughts ("attacks · name", "goes for Shield Belt", at most one per bot every 5 s; with more than four bots switched off in the feed). 3) Monster Hunt 2on2: during run 2 the feed goes on (run 2 open, run 1 closable), the run panel shows run 1's time, the live time, deaths, penalty, points, monsters left (Nali and cows not counted) and the time left to beat run 1; points chart with run 1 dashed. 4) After a game: statistics with damage and items, momentum, the whole feed (open it). Bridge: no `bad line`; `<dataDir>/bot-logs/bot-thoughts-<day>.jsonl` gets lines. Pi load with 10 players (top) |
| 66 | **Trait log, objectives** (mod 0.17.0) | Bridge and website updated. 1) Dream Team game with roster bots carrying behaviour and body traits (vulture, berserker, vampire, thick skin, phoenix, shuffle dancer …): server log lines `trait vulture on: …` / `off: … after 6s, 1 kills` and `trait summary: …` at the end; match page → "Traits in this game": per bot the traits with episodes (time, seconds, kills, died) and effects (health healed, damage prevented, dodges), values traits as passive; feed filter "Traits" shows the episodes live. 2) Settings → Dream Team → Trait report: CSV and JSON download with one row per bot, game and trait. 3) Monster Hunt 2on2 on a map with objectives (MH-NaliVillage, MH-Egypt): the run panel lists the objectives (active bold, done struck through) with "n / m", the live board's "Monsters / deaths" counts monsters. Bridge: no `bad line` |
| 67 | **Monster Hunt focus** (mod 0.17.0) | Website updated. My team → bot details → Monster Hunt focus (per bot, decision 239): in one team set one bot to Sprinter and one to Hunter (the Monster Hunt lineup shows the focus under the card), then a Dream Team Monster Hunt cup 2on2 (MH-NaliVillage or MH-Egypt), bot help (waypoint fix) on. Server log: `bot [..] <name>: focus 2` / `focus -2` once per bot, the sprinter `focus 2 - breaks off from … and moves on` and passes monsters further away; the hunter `focus -2 - attacks …` and stays to fight titans/big monsters instead of fleeing. Standard (0) plays as before |
| 68 | **Trait catalogue v2** (mod 0.18.0) | Website updated. Dream Team cup with roster bots carrying new traits (craft them on the packs page): weapon master (pick the weapon like the gun nut), juggernaut, second wind, rewind, deemer dream, overload, scavenger/health hound in DM, warden/monster whisperer/titan slayer in a Monster Hunt 2on2. Server log: `game trait deemer dream: <bot> gets a redeemer` once per game, `game trait rewind: <bot> back at …` once (not after a fall or lava), `game trait overload: <bot> amplified` on every 5th kill of a life, `health hound heads for …`; the match page → "Traits in this game" shows the new counters (bonus damage, prevented damage, health from second wind/regeneration, seconds with the favourite weapon). A bouncer bot no longer hops around all the time. No `Accessed None` in the log |
| 69 | **Patch notes** (website only) | Website updated (migration 45 runs by itself). Log in: the modal "What's new" shows the notes 243 and 242 once ("All patch notes" shows the older ones too); "Got it" or Escape, reload: it does not come again. Footer → "Patch notes" opens all notes any time, in German with the language switch. A new user (first login) and a guest on the first visit get no modal. |
| 70 | **Bot measures** (mod 0.19.0) | Bridge and website updated, mod 0.19.0 built. A Dream Team or bot-only game with 4+ bots on a map with power items and a pit (DM-Deck16][ or DM-Morpheus), 5 minutes. Bridge: no `bad line` for `pm`/`pu`. Settings → Dream Team → Trait report: "Bot measures per skill (CSV)" has a row per skill with switches, fight switches, seconds to the shot (about 0.3-2 s), fight and enforcer seconds, retreats (most with health 90+ in the first column group if the old pattern holds), items taken and quick ones; "Suicides per map (CSV)" lists e.g. `Fell` or `RocketDeath` with the map. Server log: no `Accessed None` in `MeasureFrame`/`MeasureItemTick`. |
| 71 | **Base AI by level** (mod 0.19.1) | Skill curve on, mod 0.19.1 built. 1) Bot-only 1v1s Godlike vs Godlike with rocket launcher and flak on DM-Deck16][ (10 min): fewer suicides than before (Settings → Dream Team → Trait report → "Suicides per map", `RocketDeath`/`FlakDeath`); in close fights a bot now and then fires flak primary or takes another weapon instead of the rocket. 2) Same on DM-Morpheus or DM-SpaceNoxx: fewer `Fell` deaths after rocket hits at the edge. 3) Inhuman/Godlike bots in a 2on2 on a map with a belt/amp: server log `item timing heads for … back in n s` (n ≤ 8) for bots without the item controller. 4) "Bot measures per skill": fewer fight switches per minute at Masterful+ than at Novice, `enemySwitches` filled. No `Accessed None` in `BotSwitch`/`PitPush`. |
| 72 | **Trait rework** (mod 0.19.2) | Mod 0.19.2 built, website updated. Dream Team DM with roster bots carrying the reworked traits. 1) Light feet: spectate - faster only while it runs to items or flees, normal speed in a fight; match page → "Traits in this game": light feet with a count (seconds of sprint). 2) Sniper's nest on DM-Deck16][ or DM-Morpheus: server log `heads for the sniper's nest …` only while it holds the sniper rifle, shock rifle or minigun, it camps 5-9 s; shoot it on the way or in the nest → `given up after a hit` / `leaves the sniper's nest …`, no new nest for 30 s. 3) Overload: `game trait overload: <bot> amplified` on every 6th kill of a life. 4) Thick skin/vampire/weapon master/regeneration: counters on the match page in line with the new numbers. Trait texts on the website (packs, bot details) show the new numbers. No `Accessed None` |
| 73 | **Prestige** (mod 0.20.0) | Mod 0.20.0 built, bridge updated. Test instance: a Dream Team bot with prestige points (test mode: set them on the bot, or in the database `prestige_json`), e.g. armour 3 and sprint 3, in a 1v1 against a bot without. 1) Bridge log: `bprs` line after `btrt` with nine digits. 2) Spectate: the bot spawns with 15 armour (HUD of the bot view; 40 with starter armour), it runs visibly faster to items and when it flees, not in a fight. 3) Aim/firepower/toughness: no visible check, `pnpm --filter @tourney/api bot:sim` shows their sizes. 4) A bot without points and a normal tournament behave as in 0.19.2. No `Accessed None` |
| 74 | **Signatures** (mod 0.21.0) | Mod 0.21.0 built, bridge updated. Test instance: a bought library bot with a signature (test mode / database `bots.signature_json`, e.g. `{"code":"tough","level":2,"since":1}` or `home` with the map of the game) in a Dream Team 1v1. 1) Bridge log: `bsig` line after `bprs` (`s=t2`, `m=` for home). 2) Server log without `Accessed None` in `OnTakeDamage`/`SigDealt`. 3) Effects are not visible by eye; `pnpm --filter @tourney/api bot:sim` shows their sizes (section Signaturen). 4) A bot without a signature and a normal tournament behave as in 0.20.0 |
| 75 | **Traits of wave 1** (mod 0.22.0) | Mod 0.22.0 built, website updated, skill curve on. Dream Team DM (team game, 3on3 or larger) with roster bots carrying the new traits (test mode: put them on bots). 1) Server log: `game trait arsenal: <bot> gets UT_FlakCannon` at the first spawn, `UT_Eightball` at the next; once per life `refills` when a weapon runs dry. 2) Bot log: `quartermaster heads for <ammo or weapon>` when it runs low and sees no enemy. 3) Trait log of the game on the match page: cool head and momentum episodes, clutch episodes while its side is behind by 3+ frags, quick draw windows, spawn guard damage prevented, fast hands switches, trigger discipline weapons kept / unsafe modes skipped, arsenal refills. 4) Server log without `Accessed None` in `Behind`, `ArsenalTick`, `AmmoGoal`, `BotSwitch`. 5) A bot without the new traits and a normal tournament behave as in 0.21.0 |
| 76 | **Traits of wave 2** (mod 0.23.0) | Mod 0.23.0 built, website updated, skill curve on. Dream Team team DM (3on3 or larger) on a map with shield belt, armour and keg, roster bots carrying the new traits. 1) Bot log: `item timing heads for` lines for a belt runner (also for the keg). 2) Server log: `game trait last stand: <bot>` once per life at most. 3) Trait log of the game: belt runner runs with items, escape artist episodes, close quarters hits, hitscan sniper seconds, power surge episodes after amp/belt/armour/keg, focus fire hits and kills (on the team mates' targets), last stand episodes with damage prevented. 4) Server log without `Accessed None` in `FocusHit`, `FocusThreat`, `ItemControl`, `AimSpread`. 5) A bot without the new traits and a normal tournament behave as in 0.22.0 |
| 77 | **Live map** (mod 0.24.0, experimental) | Mod 0.24.0 built, bridge and website updated. 1) Administration › Settings › Bots & live: Live map on, 4 per second. 2) Bridge machine: `node dist/cli.js level <UT>/Maps/DM-Deck16][.unr --svg deck.svg` prints polygons, points, actors and the packed size; open the SVG: the floors look like the map from above (starts green, items yellow), no sky box far away. Please try a few maps (Deck16, Morpheus, Phobos, a Monster Hunt map) and send the output if one looks wrong. 3) Run a bot-only game: the match page shows the live map with the map, both teams moving (view cones, names) and the items; no `line too long` or `Accessed None` in the logs, the server's CPU about as before. 4) A game with a human: the positions come 20 s late (the live delay), the hint says so. 5) After the game: the game's tab shows the map with play, speed and time; Monster Hunt: one track per run, monsters in orange. 6) Turn the live map off during a game: the map disappears from the match page, the mod stops sending (no `pp` lines in the bridge log at debug level) |
| 78 | **Shots on the live map** (mod 0.25.0, experimental) | Mod 0.25.0 built, bridge and website updated, live map on. 1) Bot game on a deathmatch map: in 2D and 3D the beams of shock rifle, sniper, minigun, enforcer and the pulse gun's beam reach from the shooter to where it aims, in its team's colour; rockets, grenades, shock balls, flak and ripper blades fly as dots with a tail. 2) No beam while a sniper only zooms. 3) Shell cases of enforcer and sniper do not appear as dots. 4) Monster Hunt: monster projectiles in orange. 5) Logs without `line too long` or `Accessed None` from TourneyTracker; the server's CPU about as before |
| 79 | **Lifts and doors on the live map** (mod 0.26.0, experimental) | Mod 0.26.0 built, bridge and website updated, live map on. 1) Bot game on a map with lifts (e.g. Deck16, KGalleon): in 3D the lifts are there and go up and down when bots use them, doors open and close. 2) Open the match page in the middle of a game: a door that stays open is shown open within 5 s. 3) A Monster Hunt map (NaliVillage): its doors and lifts move too. 4) Logs without `line too long` or `Accessed None` from TourneyTracker; the CPU about as before |
| 80 | **Weapon held and monster models on the live map** (mod 0.27.0, experimental) | Mod 0.27.0 built, bridge and website updated, live map on. 1) Bot game in 3D, camera Auto or Follow: the box at the top left names the bot and the weapon it holds, also while it does not fire; the bots hold their weapon model in the hand (it changes when they switch). 2) Monster Hunt in 3D: Skaarj, Krall, Brute, Titan and the other monsters show with their model and skin and run or stand; a custom monster of the map too (or a ball when its model cannot be read). 3) Logs without `line too long` or `Accessed None` from TourneyTracker; the CPU about as before |
| 81 | **Ammo and active traits on the live map** (mod 0.28.0, experimental) | Mod 0.28.0 built, bridge and website updated, live map on. 1) Dream Team game in 3D, camera Follow or Eyes on a bot: at the bottom left health, armour and ammo of the weapon held (the ammo goes down while it fires, is gone for the impact hammer, everything goes when it dies); at the bottom right the powerups (amp with seconds, belt, invisibility, boots). 2) A bot with an episode trait (vulture, berserker, last stand, momentum ...): its chip shows while the episode runs and goes when it ends or the bot dies; the trait log after the game as before. 3) Camera Eyes: the weapon held in front of the eyes, bottom right like in UT (pulse gun in the middle), the right size and angle, swaying while the bot runs, its firing animation while it fires; it changes with the weapon. 4) Logs without `line too long` or `Accessed None`; older mods still work (no ammo, no traits) |
| 82 | **Monsters with their own look on the live map** (mod 0.28.1, experimental) | Mod 0.28.1 built, bridge and website updated, live map on. 1) MH-Canyon (Icy Canyon) in 3D: the boss Ice Skaarj (`IceSkaarj9`) three times as big and with its watery skin (`Liquids.liquid4`) like in the game, the other Ice Skaarj normal; the flies (`DrawScale` 2) bigger than usual. 2) A map without such monsters: all monsters as before. 3) Watching for more than 30 s and coming in late: the looks stay the same. 4) Logs without `line too long` or `Accessed None` |
| 83 | **Hits on the live map** (mod 0.29.0, experimental) | Mod 0.29.0 built, bridge and website updated, live map on. 1) Bot game in 2D and 3D: a bot that is hit shows the damage as a number rising over its name (big hits from 50 on red), in 2D a skull where it died, in 3D it bursts into gibs with blood. 2) A health pack or armour picked up: no number. 3) After the game the replay shows the numbers too. 4) Logs without `line too long` or `Accessed None` |
| 84 | **Items on the live map** (mod 0.30.0, experimental) | Mod 0.30.0 built, bridge and website updated, live map on. 1) Bot game on a map with power items (e.g. Deck16][: amp, belt, armour, keg) in 2D: an item a bot picks up turns pale; the amp, belt, armour and keg get a ring that runs out and the seconds until they are back (amp 120, belt 60, keg 100, armour 30 at normal speed); it is solid again when it respawns in the game. Weapons with weapon stay stay solid. 2) 3D: the items lie on the map with UT's models and turn; a taken one is gone until it is back, power items show the seconds over their place. 3) Open the match page in the middle of a game: items away show within 5 s. 4) After the game the replay shows them going away and coming back (also when seeking). 5) Monster Hunt: items as above. 6) Logs without `line too long` or `Accessed None` from TourneyTracker; the CPU about as before |
| 85 | **Neuro Brawl: free for all and last man standing** (mod 0.31.0) | Mod 0.31.0 built (main and Monster Hunt package), bridge and website updated, a Neuro Brawl started from the admin (test). 1) Deathmatch with 12-16 bots: all spawn, each fights everyone, the game ends at the frag limit; the website shows the standing of all bots, kills in the feed with the right names. 2) Last man standing (`TournamentLMS`): every bot spawns with all weapons and armour, no pickups lie on the map, the scoreboard shows lives; a bot without lives stays out (ghost), the website shows it out with its place; the last one standing ends the game. 3) Bots do not get wild over time (no aggressiveness boost). 4) The result on the website lists all places. 5) Logs without `Accessed None`, `line too long` or `too many configured bots` |
| 86 | **Single shots on the live map** (mod 0.32.0, experimental) | Mod 0.32.0 built (main and Monster Hunt package), bridge and website updated, live map on. 1) Bot game with shock rifles (e.g. a shock-only arena or InstaGib) and sniper rifles: in 3D (and 2D) every shot is one short violet (sniper: pale) beam that fades within about a quarter of a second, about one per 0.8 s (sniper 0.7 s) while a bot keeps firing - no beam that stays on and follows the aim. 2) Shock alternate fire stays a ball (no beam); InstaGib's alternate fire is a beam too. 3) After the game the replay shows the same shots. 4) Logs without `Accessed None` or `line too long` |

## SmartStockBots (optional)

SmartStockBots makes the stock bots play much better. It runs on the server only; clients need nothing.
Download: [moddb.com/mods/smartstockbots](https://www.moddb.com/mods/smartstockbots/downloads/smartstockbots).
Installation on Linux/Pi (also straight from the zip) and the settings worth a look for tournaments:
[docs/server-extras.md](../../docs/server-extras.md#smartstockbots).

1. Copy `SmartStockBots.u`, `SmartStockBots.int` and `SmartStockBots.ini` into the `System` folder of the
   server installation, then scan the server on the website (Servers → Scan maps and bots).
2. Tick **SmartStockBots** in the match rules of the tournament (or `"smartStockBots": true` in the rules of a
   tournament file). The bridge adds `ServerActors=SmartStockBots.SmartStockBots` to `Tourney.ini` and removes
   it again for tournaments without it. A tournament with the box ticked does not start if `SmartStockBots.u`
   is missing (clear message on the website / in the bridge log).
3. Its settings stay in `SmartStockBots.ini`. The mod keeps held bots held: SmartStockBots' `FastRespawn`
   cannot bring a bot back before the countdown, during a pause or after the game.

## Known limitations

- A tournament pause from the bridge holds the game only while a match is live; during the ready check
  the countdown still runs.
- Players can rename themselves with the `name` command; the bridge identifies them by token anyway.
- The token fallback after a map change (by IP address) cannot tell apart two players behind the same IP.
- The HUD is only drawn while the scoreboard is closed (UT draws HUD mutators after the scoreboard check).
- Team games: `TournamentTDM` is not a `TeamGamePlus` subclass. If a human gives a bot the order "Follow me"
  (orders menu), the server log shows `Accessed None` warnings from `Bot.CloseToPointMan`; the bot keeps
  playing. Mods that check `IsA('TeamGamePlus')` may treat the game as a non-team game.
- Team games: players on the bench (substitutes not in the line-up) are spectators for the whole game; line-up
  changes apply from the next game.
- Monster Hunt: `TournamentMH` switches Monster Hunt's own time limit off and measures the run itself (game
  seconds, pauses excluded). Monster Hunt's HUD therefore shows no remaining time; the tournament banner does.
- Monster Hunt: the run counts as "exit reached" for every end of game except the time limit and "no hunters
  left". Map scripts that end the game in another way count as reaching the exit.
