/**
 * Schema migrations, applied in order at startup. The database records how many ran in
 * PRAGMA user_version. Never edit a migration that was released; append a new one.
 */
export const MIGRATIONS: string[] = [
  `
  CREATE TABLE users (
    id TEXT PRIMARY KEY,
    discord_id TEXT NOT NULL UNIQUE,
    username TEXT NOT NULL,
    display_name TEXT NOT NULL,
    display_key TEXT NOT NULL UNIQUE,
    avatar TEXT,
    is_admin INTEGER NOT NULL DEFAULT 0,
    join_token TEXT NOT NULL UNIQUE,
    created_at TEXT NOT NULL,
    last_login_at TEXT NOT NULL
  );
  CREATE TABLE sessions (
    id_hash TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL
  );
  CREATE INDEX sessions_user ON sessions(user_id);
  CREATE TABLE agents (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    token_hash TEXT NOT NULL UNIQUE,
    created_at TEXT NOT NULL,
    last_seen_at TEXT,
    info_json TEXT
  );
  CREATE TABLE inventories (
    agent_id TEXT NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
    profile_id TEXT NOT NULL,
    data_json TEXT NOT NULL,
    scanned_at TEXT NOT NULL,
    PRIMARY KEY (agent_id, profile_id)
  );
  CREATE TABLE tournaments (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    agent_id TEXT NOT NULL,
    profile_id TEXT NOT NULL,
    connect_address TEXT,
    settings_json TEXT NOT NULL,
    bot_pool_json TEXT NOT NULL,
    registration_open INTEGER NOT NULL DEFAULT 1,
    scheduled_at TEXT,
    created_by TEXT NOT NULL,
    created_at TEXT NOT NULL,
    phase TEXT NOT NULL DEFAULT 'draft',
    head_seq INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE registrations (
    tournament_id TEXT NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL,
    PRIMARY KEY (tournament_id, user_id)
  );
  CREATE TABLE watchers (
    tournament_id TEXT NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL,
    PRIMARY KEY (tournament_id, user_id)
  );
  CREATE TABLE events (
    tournament_id TEXT NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
    seq INTEGER NOT NULL,
    type TEXT NOT NULL,
    at TEXT NOT NULL,
    json TEXT NOT NULL,
    PRIMARY KEY (tournament_id, seq)
  );
  `,
  // 2: team tournaments (milestone 7). Teams exist per tournament; a registration without a team
  // is a solo player who gets drawn into a team before seeding.
  `
  CREATE TABLE teams (
    id TEXT PRIMARY KEY,
    tournament_id TEXT NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    name_key TEXT NOT NULL,
    tag TEXT,
    captain_id TEXT NOT NULL,
    invite_code TEXT NOT NULL UNIQUE,
    created_at TEXT NOT NULL,
    UNIQUE (tournament_id, name_key)
  );
  CREATE INDEX teams_tournament ON teams(tournament_id);
  ALTER TABLE registrations ADD COLUMN team_id TEXT REFERENCES teams(id) ON DELETE SET NULL;
  ALTER TABLE registrations ADD COLUMN sub INTEGER NOT NULL DEFAULT 0;
  `,
  // 3: Discord notifications (milestone 9). Players can switch off direct messages; a tournament
  // posts to the default webhook, its own webhook or nowhere. announced/reminded keep messages
  // from being sent twice.
  `
  ALTER TABLE users ADD COLUMN notify_dm INTEGER NOT NULL DEFAULT 1;
  ALTER TABLE tournaments ADD COLUMN notify_mode TEXT NOT NULL DEFAULT 'default';
  ALTER TABLE tournaments ADD COLUMN webhook_url TEXT;
  ALTER TABLE tournaments ADD COLUMN announced_at TEXT;
  ALTER TABLE tournaments ADD COLUMN reminded_at TEXT;
  `,
  // 4: statistics. A tournament counts for the statistics page when stats_enabled is set (new
  // tournaments: yes). Tournaments that exist before this update start excluded; an admin can
  // include them in the tournament form.
  `
  ALTER TABLE tournaments ADD COLUMN stats_enabled INTEGER NOT NULL DEFAULT 1;
  UPDATE tournaments SET stats_enabled = 0;
  `,
  // 5: ratings (milestone 10). A tournament counts for the ratings when ranked is set (new
  // tournaments: yes); tournaments that exist before this update never count (nothing is rated
  // retroactively). Website settings (key -> JSON value) such as "rating".
  `
  ALTER TABLE tournaments ADD COLUMN ranked INTEGER NOT NULL DEFAULT 1;
  UPDATE tournaments SET ranked = 0;
  CREATE TABLE settings (
    key TEXT PRIMARY KEY,
    value_json TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  `,
  // 6: seasons. Lifetime statistics count every tournament; a "season tournament" (seasonal)
  // counts for the ratings and the season statistics and records of the season in which its
  // first game is played. One switch replaces stats_enabled and ranked. A season keeps the
  // rating settings it ran with (rating_json), so later changes do not alter its archive.
  `
  ALTER TABLE tournaments ADD COLUMN seasonal INTEGER NOT NULL DEFAULT 1;
  UPDATE tournaments SET seasonal = ranked;
  ALTER TABLE tournaments DROP COLUMN ranked;
  ALTER TABLE tournaments DROP COLUMN stats_enabled;
  CREATE TABLE seasons (
    number INTEGER PRIMARY KEY,
    start_date TEXT NOT NULL,
    end_date TEXT NOT NULL,
    rating_json TEXT NOT NULL,
    ended_at TEXT,
    created_at TEXT NOT NULL
  );
  `,
  // 7: bot control center. The website keeps its own bots (no limit, ids that statistics and
  // ratings follow) and bot clans (a tag in front of the name in the game). Look and play style
  // as in UT's bot configuration, plus personality (chat lines, rivals), bio, active/retired.
  `
  CREATE TABLE bot_clans (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    name_key TEXT NOT NULL UNIQUE,
    tag TEXT NOT NULL,
    color TEXT,
    description TEXT,
    created_at TEXT NOT NULL
  );
  CREATE TABLE bots (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    name_key TEXT NOT NULL UNIQUE,
    clan_id TEXT REFERENCES bot_clans(id) ON DELETE SET NULL,
    skill REAL NOT NULL DEFAULT 4,
    bot_class TEXT,
    skin TEXT,
    face TEXT,
    traits_json TEXT NOT NULL,
    personality_json TEXT NOT NULL,
    bio TEXT,
    color TEXT,
    active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE INDEX bots_clan ON bots(clan_id);
  `,
  // 8: betting with Neuro (virtual currency, per season). Bets on the winner of a match; the
  // settlement is derived from the event log (like the statistics). Rescues (bailouts) are
  // stored because they happen at a point in time. Each season keeps its betting settings.
  `
  ALTER TABLE seasons ADD COLUMN betting_json TEXT;
  CREATE TABLE bets (
    id TEXT PRIMARY KEY,
    season INTEGER NOT NULL,
    tournament_id TEXT NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
    match_id TEXT NOT NULL,
    kind TEXT NOT NULL,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    pick TEXT NOT NULL,
    amount INTEGER NOT NULL,
    all_in INTEGER NOT NULL DEFAULT 0,
    placed_at TEXT NOT NULL,
    UNIQUE (tournament_id, match_id, kind, user_id)
  );
  CREATE INDEX bets_season ON bets(season);
  CREATE INDEX bets_user ON bets(user_id, season);
  CREATE TABLE bet_bailouts (
    id TEXT PRIMARY KEY,
    season INTEGER NOT NULL REFERENCES seasons(number) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    amount INTEGER NOT NULL,
    at TEXT NOT NULL
  );
  CREATE INDEX bet_bailouts_season ON bet_bailouts(season);
  `,
  // 9: the control center's bots bet too. A bet or rescue belongs to a user or to a bot.
  `
  CREATE TABLE bets_new (
    id TEXT PRIMARY KEY,
    season INTEGER NOT NULL,
    tournament_id TEXT NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
    match_id TEXT NOT NULL,
    kind TEXT NOT NULL,
    user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
    bot_id TEXT REFERENCES bots(id) ON DELETE CASCADE,
    pick TEXT NOT NULL,
    amount INTEGER NOT NULL,
    all_in INTEGER NOT NULL DEFAULT 0,
    placed_at TEXT NOT NULL,
    CHECK ((user_id IS NULL) <> (bot_id IS NULL))
  );
  INSERT INTO bets_new (id, season, tournament_id, match_id, kind, user_id, pick, amount, all_in, placed_at)
    SELECT id, season, tournament_id, match_id, kind, user_id, pick, amount, all_in, placed_at FROM bets;
  DROP TABLE bets;
  ALTER TABLE bets_new RENAME TO bets;
  CREATE UNIQUE INDEX bets_user_match ON bets(tournament_id, match_id, kind, user_id) WHERE user_id IS NOT NULL;
  CREATE UNIQUE INDEX bets_bot_match ON bets(tournament_id, match_id, kind, bot_id) WHERE bot_id IS NOT NULL;
  CREATE INDEX bets_season ON bets(season);
  CREATE TABLE bet_bailouts_new (
    id TEXT PRIMARY KEY,
    season INTEGER NOT NULL REFERENCES seasons(number) ON DELETE CASCADE,
    user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
    bot_id TEXT REFERENCES bots(id) ON DELETE CASCADE,
    amount INTEGER NOT NULL,
    at TEXT NOT NULL,
    CHECK ((user_id IS NULL) <> (bot_id IS NULL))
  );
  INSERT INTO bet_bailouts_new (id, season, user_id, amount, at)
    SELECT id, season, user_id, amount, at FROM bet_bailouts;
  DROP TABLE bet_bailouts;
  ALTER TABLE bet_bailouts_new RENAME TO bet_bailouts;
  CREATE INDEX bet_bailouts_season ON bet_bailouts(season);
  `,
  // 10: tournament series: a template that creates a tournament every week (or every n weeks).
  `
  CREATE TABLE series (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    template_json TEXT NOT NULL,
    weekday INTEGER NOT NULL,
    time TEXT NOT NULL,
    every_weeks INTEGER NOT NULL DEFAULT 1,
    lead_days INTEGER NOT NULL DEFAULT 7,
    anchor_date TEXT NOT NULL,
    next_number INTEGER NOT NULL DEFAULT 1,
    last_start TEXT,
    active INTEGER NOT NULL DEFAULT 1,
    created_by TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  ALTER TABLE tournaments ADD COLUMN series_id TEXT REFERENCES series(id) ON DELETE SET NULL;
  `,
  // 11: the Neuro shop: purchases (paid with the season's Neuro, kept for good) and the look a
  // user wears (title, colour, frame, badge, banner, fanfare).
  `
  CREATE TABLE shop_purchases (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    item_id TEXT NOT NULL,
    season INTEGER NOT NULL,
    price INTEGER NOT NULL,
    at TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'ok',
    data_json TEXT
  );
  CREATE INDEX shop_purchases_user ON shop_purchases(user_id);
  CREATE INDEX shop_purchases_season ON shop_purchases(season);
  ALTER TABLE users ADD COLUMN look_json TEXT;
  `,
  // 12: the bot pool comes from the bot control center (active bots) until the seeding.
  `
  ALTER TABLE tournaments ADD COLUMN bots_from_library INTEGER NOT NULL DEFAULT 0;
  `,
  // 13: series on several weekdays or daily, at several times or every n hours; the lead time in
  // minutes; tournaments that start by themselves at their start time.
  `
  ALTER TABLE series ADD COLUMN schedule_json TEXT;
  ALTER TABLE series ADD COLUMN lead_minutes INTEGER NOT NULL DEFAULT 10080;
  UPDATE series SET
    schedule_json = '{"days":[' || weekday || '],"times":["' || time || '"]}',
    lead_minutes = lead_days * 1440;
  ALTER TABLE tournaments ADD COLUMN auto_start INTEGER NOT NULL DEFAULT 0;
  `,
  // 14: Neuro ledger: earnings and spendings besides bets and the shop (Dream Team), one row per
  // booking, `ref` makes bookings idempotent.
  `
  CREATE TABLE neuro_ledger (
    id TEXT PRIMARY KEY,
    season INTEGER NOT NULL,
    user_id TEXT NOT NULL,
    kind TEXT NOT NULL,
    amount INTEGER NOT NULL,
    ref TEXT NOT NULL UNIQUE,
    at TEXT NOT NULL,
    meta_json TEXT
  );
  CREATE INDEX neuro_ledger_season ON neuro_ledger(season, user_id);
  `,
  // 15: Unreal Dream Team. Tournaments get a kind ("udt" ones stay out of the statistics); bots
  // made by managers live in the library (inactive) with their owner; teams, rosters (a bot
  // belongs to one manager per season), market days, values, offers, bids, event entries.
  `
  ALTER TABLE tournaments ADD COLUMN kind TEXT NOT NULL DEFAULT 'standard';
  ALTER TABLE bots ADD COLUMN udt_owner TEXT;
  ALTER TABLE bots ADD COLUMN udt_origin TEXT;
  CREATE TABLE udt_teams (
    season INTEGER NOT NULL,
    user_id TEXT NOT NULL,
    name TEXT NOT NULL,
    name_key TEXT NOT NULL,
    tag TEXT NOT NULL,
    tag_key TEXT NOT NULL,
    created_at TEXT NOT NULL,
    PRIMARY KEY (season, user_id),
    UNIQUE (season, name_key),
    UNIQUE (season, tag_key)
  );
  CREATE TABLE udt_roster (
    season INTEGER NOT NULL,
    bot_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    price INTEGER NOT NULL,
    acquired_at TEXT NOT NULL,
    starter INTEGER NOT NULL DEFAULT 0,
    dm_slot INTEGER,
    mh_slot INTEGER,
    bench INTEGER,
    stamina INTEGER NOT NULL DEFAULT 100,
    xp INTEGER NOT NULL DEFAULT 0,
    striking INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (season, bot_id)
  );
  CREATE INDEX udt_roster_user ON udt_roster(season, user_id);
  CREATE TABLE udt_days (
    day TEXT PRIMARY KEY,
    season INTEGER NOT NULL,
    economy_index REAL NOT NULL,
    done_at TEXT NOT NULL
  );
  CREATE TABLE udt_values (
    bot_id TEXT NOT NULL,
    day TEXT NOT NULL,
    value INTEGER NOT NULL,
    PRIMARY KEY (bot_id, day)
  );
  CREATE TABLE udt_offers (
    day TEXT NOT NULL,
    bot_id TEXT NOT NULL,
    min_price INTEGER NOT NULL,
    PRIMARY KEY (day, bot_id)
  );
  CREATE TABLE udt_bids (
    id TEXT PRIMARY KEY,
    day TEXT NOT NULL,
    bot_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    amount INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'open',
    created_at TEXT NOT NULL,
    UNIQUE (day, bot_id, user_id)
  );
  CREATE TABLE udt_entries (
    tournament_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    created_at TEXT NOT NULL,
    PRIMARY KEY (tournament_id, user_id)
  );
  `,
  // 16: Dream Team tournaments: their rules (team value cap, star limit) as JSON.
  `
  ALTER TABLE tournaments ADD COLUMN udt_json TEXT;
  `,
  // 17: Dream Team packs and traits: trait cards (in the inventory or on a roster bot), the
  // pity counters per box and season, the manager's scrap.
  `
  CREATE TABLE udt_traits (
    id TEXT PRIMARY KEY,
    season INTEGER NOT NULL,
    user_id TEXT NOT NULL,
    code TEXT NOT NULL,
    bot_id TEXT,
    weapon TEXT,
    source TEXT NOT NULL,
    created_at TEXT NOT NULL,
    assigned_at TEXT
  );
  CREATE INDEX udt_traits_user ON udt_traits(season, user_id);
  CREATE TABLE udt_pity (
    season INTEGER NOT NULL,
    user_id TEXT NOT NULL,
    box TEXT NOT NULL,
    since_epic INTEGER NOT NULL DEFAULT 0,
    since_legendary INTEGER NOT NULL DEFAULT 0,
    opened INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (season, user_id, box)
  );
  ALTER TABLE udt_teams ADD COLUMN scrap INTEGER NOT NULL DEFAULT 0;
  `,
  // 18: Dream Team trades between managers: bots (with their traits) and Neuro both ways, the
  // proposer's Neuro and fee held until the offer is decided.
  `
  CREATE TABLE udt_trades (
    id TEXT PRIMARY KEY,
    season INTEGER NOT NULL,
    from_user TEXT NOT NULL,
    to_user TEXT NOT NULL,
    give_json TEXT NOT NULL,
    take_json TEXT NOT NULL,
    give_neuro INTEGER NOT NULL DEFAULT 0,
    take_neuro INTEGER NOT NULL DEFAULT 0,
    give_value INTEGER NOT NULL,
    take_value INTEGER NOT NULL,
    fee_from INTEGER NOT NULL DEFAULT 0,
    fee_to INTEGER NOT NULL DEFAULT 0,
    message TEXT,
    status TEXT NOT NULL DEFAULT 'open',
    reason TEXT,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    decided_at TEXT
  );
  CREATE INDEX udt_trades_to ON udt_trades(season, to_user, status);
  CREATE INDEX udt_trades_from ON udt_trades(season, from_user, status);
  `,
  // 19: Dream Team high stakes: the entry ticket a manager paid (and its ledger ref).
  `
  ALTER TABLE udt_entries ADD COLUMN ticket INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE udt_entries ADD COLUMN ticket_ref TEXT;
  `,
  // 20: Dream Team academy: the managers' own bots (starter, scouted talents, apprentices) with
  // their potential and development, the current scout report, games per roster bot.
  `
  CREATE TABLE udt_bots (
    bot_id TEXT PRIMARY KEY,
    season INTEGER NOT NULL,
    user_id TEXT NOT NULL,
    origin TEXT NOT NULL,
    potential INTEGER NOT NULL,
    points_spent INTEGER NOT NULL DEFAULT 0,
    mentor_id TEXT,
    created_at TEXT NOT NULL
  );
  CREATE INDEX udt_bots_user ON udt_bots(season, user_id);
  INSERT INTO udt_bots (bot_id, season, user_id, origin, potential, created_at)
    SELECT r.bot_id, r.season, r.user_id, 'starter', MIN(7, CAST(ROUND(b.skill) AS INTEGER) + 2), r.acquired_at
    FROM udt_roster r JOIN bots b ON b.id = r.bot_id WHERE r.starter = 1;
  CREATE TABLE udt_scouts (
    season INTEGER NOT NULL,
    user_id TEXT NOT NULL,
    talents_json TEXT NOT NULL,
    report_json TEXT NOT NULL,
    created_at TEXT NOT NULL,
    PRIMARY KEY (season, user_id)
  );
  ALTER TABLE udt_roster ADD COLUMN games INTEGER NOT NULL DEFAULT 0;
  `,
  // 21: Dream Team graduation: an own bot nominated by its manager, graduated (approved by an
  // admin) into the library or rejected; with honours from level 10.
  `
  ALTER TABLE udt_bots ADD COLUMN status TEXT NOT NULL DEFAULT 'own';
  ALTER TABLE udt_bots ADD COLUMN nominated_at TEXT;
  ALTER TABLE udt_bots ADD COLUMN graduated_at TEXT;
  ALTER TABLE udt_bots ADD COLUMN honours INTEGER NOT NULL DEFAULT 0;
  `,
  // 22: Dream Team blueprints from packs: blanks and signature blueprints a manager builds an
  // own bot from (with a creation licence).
  `
  CREATE TABLE udt_blueprints (
    id TEXT PRIMARY KEY,
    season INTEGER NOT NULL,
    user_id TEXT NOT NULL,
    rarity TEXT NOT NULL,
    created_at TEXT NOT NULL,
    used_at TEXT,
    bot_id TEXT
  );
  CREATE INDEX udt_blueprints_user ON udt_blueprints(season, user_id);
  `,
  // 23: careers: retired bots in the hall of fame with their career at the time.
  `
  CREATE TABLE udt_hall (
    bot_id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    season INTEGER,
    retired_at TEXT NOT NULL,
    career_json TEXT NOT NULL
  );
  `,
  // 24: Dream Team AI managers (users with discord id "ai:<n>") and their personality.
  `
  CREATE TABLE udt_ai (
    user_id TEXT PRIMARY KEY,
    n INTEGER NOT NULL UNIQUE,
    personality TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  `,
  // 25: Dream Team tags are used as they are (any signs); the old ones get the brackets they had.
  `
  UPDATE udt_teams SET tag = '[' || tag || ']', tag_key = '[' || tag_key || ']';
  `,
  // 26: Dream Team tournaments sign up through the Dream Team (the manager enters the team):
  // registrations and teams made on the tournament page before had no effect and go.
  `
  DELETE FROM registrations WHERE tournament_id IN (SELECT id FROM tournaments WHERE kind = 'udt');
  DELETE FROM teams WHERE tournament_id IN (SELECT id FROM tournaments WHERE kind = 'udt');
  UPDATE tournaments SET seasonal = 1 WHERE kind = 'udt';
  `,
  // 27: Dream Team: a manager's switch "enter automatically when possible".
  `
  ALTER TABLE udt_teams ADD COLUMN auto_enter INTEGER NOT NULL DEFAULT 0;
  `,
  // 28: Dream Team: an own bot can be renamed once (free).
  `
  ALTER TABLE udt_bots ADD COLUMN renamed INTEGER NOT NULL DEFAULT 0;
  `,
  // 29: Dream Team market: the demand factor of an offer (the list shows "in demand" / "cheap").
  `
  ALTER TABLE udt_offers ADD COLUMN demand REAL NOT NULL DEFAULT 1;
  `,
  // 30: replays of games (Monster Hunt: runs): the whole feed and a timeline, compressed JSON.
  // Deleted with the tournament and after the days set under Settings (live.replayDays).
  `
  CREATE TABLE game_replays (
    tournament_id TEXT NOT NULL,
    match_id TEXT NOT NULL,
    game INTEGER NOT NULL,
    run INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    data BLOB NOT NULL,
    PRIMARY KEY (tournament_id, match_id, game, run)
  );
  CREATE INDEX game_replays_created ON game_replays(created_at);
  `,
  // 31: Dream Team: an own bot's one breakthrough (potential and skill +1, values cut).
  `
  ALTER TABLE udt_bots ADD COLUMN breakthrough INTEGER NOT NULL DEFAULT 0;
  `,
  // 32: Dream Team tournaments keep the season they belong to (null: the season of created_at).
  `
  ALTER TABLE tournaments ADD COLUMN udt_season INTEGER;
  `,
  // 33: Dream Team salaries not paid are owed (a strike ends when they are paid).
  `
  ALTER TABLE udt_roster ADD COLUMN salary_due INTEGER NOT NULL DEFAULT 0;
  `,
  // 34: Dream Team own bots keep the potential window they were made with (drawn, not from the id).
  `
  ALTER TABLE udt_bots ADD COLUMN window_lo INTEGER;
  ALTER TABLE udt_bots ADD COLUMN window_hi INTEGER;
  `,
  // 35: the rescue rules of decision 196 hold for losses from now on (the wallets are replayed:
  // earlier losses keep the rescue they had).
  `
  INSERT OR IGNORE INTO settings (key, value_json, updated_at)
  VALUES ('rescueRulesFrom', json_quote(strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
  `,
  // 36: Dream Team matches are played, never simulated: drafts and series templates watch.
  `
  UPDATE tournaments SET settings_json = json_set(settings_json, '$.botMatchMode', 'watch')
  WHERE kind = 'udt' AND phase = 'draft';
  UPDATE series SET template_json = json_set(template_json, '$.settings.botMatchMode', 'watch')
  WHERE json_extract(template_json, '$.kind') = 'udt';
  `,
  // 37: indexes for a bettor's bets and a match's bets (wallets are read for every bot that
  // bets; migration 9 had dropped the index per user).
  `
  CREATE INDEX IF NOT EXISTS bets_user ON bets(user_id, season);
  CREATE INDEX IF NOT EXISTS bets_bot ON bets(bot_id, season);
  CREATE INDEX IF NOT EXISTS bets_match ON bets(tournament_id, match_id);
  `,
  // 38: own Dream Team bots can be traded: who made a bot (licences, breeder) is kept apart from
  // who owns it now (user_id).
  `
  ALTER TABLE udt_bots ADD COLUMN made_by TEXT;
  UPDATE udt_bots SET made_by = user_id;
  `,
  // 39: Dream Team keepers (league plan L-E7): up to two own bots a manager keeps for the next
  // season (chosen at the season's end, taken over when the team is founded again).
  `
  ALTER TABLE udt_bots ADD COLUMN kept_from INTEGER;
  ALTER TABLE udt_bots ADD COLUMN mentor_season INTEGER;
  UPDATE udt_bots SET mentor_season = season WHERE mentor_id IS NOT NULL;
  CREATE TABLE udt_keepers (
    season INTEGER NOT NULL,
    user_id TEXT NOT NULL,
    bot_id TEXT NOT NULL,
    chosen_at TEXT NOT NULL,
    applied_at TEXT,
    PRIMARY KEY (season, bot_id)
  );
  CREATE INDEX udt_keepers_user ON udt_keepers(user_id, season);
  `,
  // 40: the Dream Team league: clubs (a manager's for good, AI clubs), a season's run, the clubs
  // of a season with their tier and table, the fixtures (played, simulated, postponed).
  `
  CREATE TABLE league_clubs (
    id TEXT PRIMARY KEY,
    user_id TEXT UNIQUE,
    name TEXT NOT NULL,
    tag TEXT NOT NULL,
    seed TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE TABLE league_runs (
    season INTEGER PRIMARY KEY,
    test INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL,
    tiers INTEGER NOT NULL,
    size INTEGER NOT NULL,
    per_evening INTEGER NOT NULL,
    plan_json TEXT NOT NULL,
    table_money INTEGER NOT NULL DEFAULT 1,
    placement TEXT NOT NULL DEFAULT 'cup',
    champion TEXT,
    started_at TEXT NOT NULL,
    ended_at TEXT
  );
  CREATE TABLE league_seasons (
    season INTEGER NOT NULL,
    club_id TEXT NOT NULL,
    tier INTEGER NOT NULL,
    strength REAL,
    place INTEGER,
    next_tier INTEGER,
    final_place INTEGER,
    points INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (season, club_id)
  );
  CREATE TABLE league_fixtures (
    id TEXT PRIMARY KEY,
    season INTEGER NOT NULL,
    tier INTEGER NOT NULL,
    matchday INTEGER NOT NULL,
    kind TEXT NOT NULL,
    leg INTEGER NOT NULL DEFAULT 0,
    home TEXT NOT NULL,
    away TEXT NOT NULL,
    day TEXT NOT NULL,
    scheduled_at TEXT NOT NULL,
    map TEXT,
    real INTEGER NOT NULL DEFAULT 0,
    tournament_id TEXT,
    status TEXT NOT NULL DEFAULT 'scheduled',
    home_frags INTEGER,
    away_frags INTEGER,
    overtime INTEGER NOT NULL DEFAULT 0,
    winner TEXT,
    reveal_at TEXT,
    postponed INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX league_fixtures_season ON league_fixtures(season, day);
  CREATE INDEX league_fixtures_tournament ON league_fixtures(tournament_id);
  `,
  // 41: a league tie's games won per side (relegation and final four are best of three).
  `
  ALTER TABLE league_fixtures ADD COLUMN home_wins INTEGER;
  ALTER TABLE league_fixtures ADD COLUMN away_wins INTEGER;
  `,
  // 42: blueprints given as a gift (outside the limit), notices shown once after login, and the
  // owner's apology for blueprints lost to a full inventory: one legendary blueprint for every
  // manager of the latest Dream Team season (AI managers left out).
  `
  ALTER TABLE udt_blueprints ADD COLUMN source TEXT NOT NULL DEFAULT 'pack';
  CREATE TABLE user_notices (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    kind TEXT NOT NULL,
    data_json TEXT,
    created_at TEXT NOT NULL,
    seen_at TEXT
  );
  CREATE INDEX user_notices_user ON user_notices(user_id, seen_at);
  INSERT INTO udt_blueprints (id, season, user_id, rarity, created_at, source)
    SELECT 'g' || lower(hex(randomblob(6))), t.season, t.user_id, 'legendary',
      strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), 'gift'
    FROM udt_teams t
    WHERE t.season = (SELECT MAX(season) FROM udt_teams)
      AND t.user_id NOT IN (SELECT user_id FROM udt_ai)
      AND t.user_id IN (SELECT id FROM users);
  INSERT INTO user_notices (id, user_id, kind, data_json, created_at)
    SELECT 'n' || lower(hex(randomblob(6))), user_id, 'blueprint-apology',
      '{"rarity":"legendary","season":' || season || '}', created_at
    FROM udt_blueprints WHERE source = 'gift';
  `,
  // 43: the manager's Monster Hunt focus (-2 hunter … 2 sprinter, 0 the standard behaviour).
  `
  ALTER TABLE udt_teams ADD COLUMN mh_focus INTEGER NOT NULL DEFAULT 0;
  `,
  // 44: the Monster Hunt focus per bot (Mario 31.10.: not for the whole lineup); each roster bot
  // starts with its team's focus. udt_teams.mh_focus stays unused.
  `
  ALTER TABLE udt_roster ADD COLUMN mh_focus INTEGER NOT NULL DEFAULT 0;
  UPDATE udt_roster SET mh_focus = COALESCE(
    (SELECT t.mh_focus FROM udt_teams t
      WHERE t.season = udt_roster.season AND t.user_id = udt_roster.user_id), 0);
  `,
  // 45: the last patch note a user saw (decision 243). Everybody so far saw up to 241: the
  // first update modal shows the notes from 242 on.
  `
  ALTER TABLE users ADD COLUMN patch_seen INTEGER NOT NULL DEFAULT 0;
  UPDATE users SET patch_seen = 241;
  `,
  // 46: a snapshot of every Dream Team team and roster bot per market day (decision 244), for
  // analyses of the economy and the bots' development over a season (no history before).
  `
  CREATE TABLE udt_team_days (
    day TEXT NOT NULL,
    season INTEGER NOT NULL,
    user_id TEXT NOT NULL,
    ai INTEGER NOT NULL,
    active INTEGER NOT NULL,
    cash INTEGER NOT NULL,
    staked INTEGER NOT NULL,
    book INTEGER NOT NULL,
    roster_value INTEGER NOT NULL,
    salary_week INTEGER NOT NULL,
    salary_due INTEGER NOT NULL,
    roster INTEGER NOT NULL,
    striking INTEGER NOT NULL,
    top5_skill REAL NOT NULL,
    traits INTEGER NOT NULL,
    blueprints INTEGER NOT NULL,
    PRIMARY KEY (day, user_id)
  );
  CREATE INDEX udt_team_days_season ON udt_team_days(season, day);
  CREATE TABLE udt_bot_days (
    day TEXT NOT NULL,
    season INTEGER NOT NULL,
    bot_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    origin TEXT NOT NULL,
    skill REAL NOT NULL,
    eff_skill REAL NOT NULL,
    value_score REAL NOT NULL,
    level INTEGER NOT NULL,
    xp INTEGER NOT NULL,
    points_spent INTEGER NOT NULL,
    potential INTEGER,
    value INTEGER NOT NULL,
    cap_value INTEGER NOT NULL,
    price INTEGER NOT NULL,
    salary INTEGER NOT NULL,
    stamina INTEGER NOT NULL,
    form TEXT NOT NULL,
    phase TEXT,
    games INTEGER NOT NULL,
    dm_slot INTEGER,
    bench INTEGER,
    striking INTEGER NOT NULL,
    trait_codes TEXT NOT NULL,
    PRIMARY KEY (day, bot_id)
  );
  CREATE INDEX udt_bot_days_season ON udt_bot_days(season, day);
  `,
  // 47: feedback of the players (decision 245): the season survey (one answer per user and
  // season, open while an admin has it open) and notes at any time.
  `
  CREATE TABLE feedback (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    season INTEGER,
    kind TEXT NOT NULL,
    area TEXT,
    answers_json TEXT NOT NULL DEFAULT '{}',
    texts_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE UNIQUE INDEX feedback_survey ON feedback(season, user_id) WHERE kind = 'survey';
  CREATE INDEX feedback_user ON feedback(user_id, created_at);
  CREATE TABLE feedback_surveys (
    season INTEGER PRIMARY KEY,
    opened_at TEXT NOT NULL,
    closed_at TEXT
  );
  `,
  // 48: the league's band per tier (decisions 251, 252): AI clubs' traits per bot and the
  // self-regulating factor with the humans' recent win rate against AI clubs.
  `
  ALTER TABLE league_runs ADD COLUMN band_json TEXT NOT NULL DEFAULT '[]';
  `,
  // 49: prestige of own bots (decision 262, plan Season 3 P3): the menu, bought points, stars,
  // the ascension, and the stages of past seasons (the yearbook's marks).
  `
  ALTER TABLE udt_bots ADD COLUMN prestige_json TEXT NOT NULL DEFAULT '{}';
  ALTER TABLE udt_bots ADD COLUMN prestige_bought INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE udt_bots ADD COLUMN stars INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE udt_bots ADD COLUMN ascended INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE udt_bots ADD COLUMN marks_json TEXT NOT NULL DEFAULT '[]';
  `,
  // 50: club upgrades of a manager per season (decision 264): training ground, physio, scouting.
  `
  CREATE TABLE udt_club (
    season INTEGER NOT NULL,
    user_id TEXT NOT NULL,
    kind TEXT NOT NULL,
    bought_at TEXT NOT NULL,
    PRIMARY KEY (season, user_id, kind)
  );
  `,
  // 51: the club house in levels (decision 266): a building's level, what the fan shop earned,
  // the trophy room's crest. The one-level buildings of 264 (training +10 %, physio −20 %,
  // scouting cheaper and sharper) are level 2 now.
  `
  ALTER TABLE udt_club ADD COLUMN level INTEGER NOT NULL DEFAULT 1;
  ALTER TABLE udt_club ADD COLUMN earned INTEGER NOT NULL DEFAULT 0;
  UPDATE udt_club SET level = 2 WHERE kind IN ('training', 'physio', 'scouting');
  ALTER TABLE udt_teams ADD COLUMN crest_json TEXT;
  `,
  // 52: a talent's hidden trait (decision 267) and when it came free (level 10).
  `
  ALTER TABLE udt_bots ADD COLUMN anlage TEXT;
  ALTER TABLE udt_bots ADD COLUMN anlage_at TEXT;
  `,
  // 53: a hidden trait that came free and the manager has not been told yet (decision 268):
  // 1 into the inventory, 2 held already (scrap).
  `
  ALTER TABLE udt_bots ADD COLUMN anlage_news INTEGER NOT NULL DEFAULT 0;
  `,
  // 54: settling in (decision 269): a bought bot's Dream Team games for its team (a trade starts
  // again) and its prestige points set once settled.
  `
  ALTER TABLE udt_roster ADD COLUMN settle_games INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE udt_roster ADD COLUMN prestige_json TEXT NOT NULL DEFAULT '{}';
  `,
  // 55: loans (decision 270): the market day a loaned bot goes back and the fee paid.
  `
  ALTER TABLE udt_roster ADD COLUMN loan_until TEXT;
  ALTER TABLE udt_roster ADD COLUMN loan_fee INTEGER NOT NULL DEFAULT 0;
  `,
  // 56: signatures (decision 273): a library bot's for good, the seasons they were drawn in, an
  // apprentice's inherited one for its season.
  `
  CREATE TABLE udt_signatures (
    bot_id TEXT PRIMARY KEY,
    signature_json TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE TABLE udt_signature_runs (
    season INTEGER PRIMARY KEY,
    done_at TEXT NOT NULL,
    drawn INTEGER NOT NULL
  );
  ALTER TABLE udt_bots ADD COLUMN signature_json TEXT;
  `,
  // 57: server pool (decision 282): a tournament takes a free server of the pool when it starts;
  // a server can leave the pool (no automatic games, fixed ones still run).
  `
  ALTER TABLE tournaments ADD COLUMN server_auto INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE agents ADD COLUMN in_pool INTEGER NOT NULL DEFAULT 1;
  `,
  // 58: moderation (decision 283): moderators, bans and warnings; the queue of flagged and
  // reported texts, the reports and what moderators did.
  `
  ALTER TABLE users ADD COLUMN is_moderator INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE users ADD COLUMN banned_until TEXT;
  ALTER TABLE users ADD COLUMN text_ban_until TEXT;
  ALTER TABLE users ADD COLUMN warnings INTEGER NOT NULL DEFAULT 0;
  CREATE TABLE moderation_items (
    id TEXT PRIMARY KEY,
    kind TEXT NOT NULL,
    ref TEXT NOT NULL,
    user_id TEXT,
    text TEXT NOT NULL,
    source TEXT NOT NULL,
    term TEXT,
    reports INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'open',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    decided_by TEXT,
    decided_at TEXT
  );
  CREATE INDEX moderation_items_open ON moderation_items (status, kind, ref);
  CREATE TABLE moderation_reports (
    item_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    reason TEXT NOT NULL,
    created_at TEXT NOT NULL,
    PRIMARY KEY (item_id, user_id)
  );
  CREATE TABLE moderation_log (
    id TEXT PRIMARY KEY,
    at TEXT NOT NULL,
    by_user TEXT,
    action TEXT NOT NULL,
    target_user TEXT,
    kind TEXT,
    ref TEXT,
    detail_json TEXT
  );
  `,
  // 59: last activity of a user (decision 290): logins are rare with 30-day sessions.
  `
  ALTER TABLE users ADD COLUMN last_seen_at TEXT;
  `,
  // 60: parallel matches (decision 291): servers a tournament may use at once, and the extra
  // servers (lanes) it plays on now.
  `
  ALTER TABLE tournaments ADD COLUMN parallel INTEGER NOT NULL DEFAULT 1;
  ALTER TABLE tournaments ADD COLUMN lanes_json TEXT NOT NULL DEFAULT '[]';
  `,
  // 61: tournament presets per admin (decision 325): the form's settings without name and date.
  `
  CREATE TABLE tournament_presets (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    name TEXT NOT NULL,
    name_key TEXT NOT NULL,
    body_json TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE UNIQUE INDEX tournament_presets_name ON tournament_presets (user_id, name_key);
  `,
  // 62: Dream Team challenges (decision 334): one manager challenges another (or everybody) to a
  // match at a fixed time in the challenge window, both stakes held until it is decided.
  `
  CREATE TABLE udt_challenges (
    id TEXT PRIMARY KEY,
    season INTEGER NOT NULL,
    from_user TEXT NOT NULL,
    to_user TEXT,
    open_scope TEXT,
    open_tier INTEGER,
    status TEXT NOT NULL DEFAULT 'pending',
    mode TEXT NOT NULL,
    team_size INTEGER NOT NULL,
    best_of INTEGER NOT NULL,
    map TEXT,
    hardness TEXT,
    stake INTEGER NOT NULL DEFAULT 0,
    fee_pct INTEGER NOT NULL DEFAULT 0,
    scheduled_at TEXT NOT NULL,
    ends_at TEXT NOT NULL,
    agent_id TEXT,
    tournament_id TEXT,
    counter_of TEXT,
    rematch_of TEXT,
    round INTEGER NOT NULL DEFAULT 1,
    message TEXT,
    reason TEXT,
    winner_user TEXT,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    answered_at TEXT,
    decided_at TEXT
  );
  CREATE INDEX udt_challenges_time ON udt_challenges (season, scheduled_at);
  CREATE INDEX udt_challenges_to ON udt_challenges (to_user, status);
  CREATE INDEX udt_challenges_from ON udt_challenges (from_user, status);
  `,
  // 63: stamina made visible (decisions 371, 372): every change of a roster bot's stamina with
  // its reason, and the manager's automatic rest before a draw.
  `
  CREATE TABLE udt_stamina_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    season INTEGER NOT NULL,
    user_id TEXT NOT NULL,
    bot_id TEXT NOT NULL,
    at TEXT NOT NULL,
    delta INTEGER NOT NULL,
    after INTEGER NOT NULL,
    reason TEXT NOT NULL,
    ref TEXT,
    games INTEGER
  );
  CREATE INDEX udt_stamina_log_user ON udt_stamina_log (season, user_id, at);
  ALTER TABLE udt_teams ADD COLUMN auto_rest_json TEXT;
  `,
  // 64: bots picked for one cup or challenge (decision 383): `ref` is "cup:<tournament>" or
  // "challenge:<id>"; without a row the lineup plays.
  `
  CREATE TABLE udt_picks (
    user_id TEXT NOT NULL,
    ref TEXT NOT NULL,
    season INTEGER NOT NULL,
    bots_json TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (user_id, ref)
  );
  `,
  // 65: cups a manager left by hand (decision 390): "enter automatically" keeps out of them.
  `
  CREATE TABLE udt_auto_skips (
    user_id TEXT NOT NULL,
    tournament_id TEXT NOT NULL,
    created_at TEXT NOT NULL,
    PRIMARY KEY (user_id, tournament_id)
  );
  `,
  // 66: the draws of Dream Team cups (decision 392): fair share and drawn per human entry.
  `
  CREATE TABLE udt_draw_log (
    tournament_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    share REAL NOT NULL,
    drawn INTEGER NOT NULL,
    created_at TEXT NOT NULL,
    PRIMARY KEY (tournament_id, user_id)
  );
  CREATE INDEX udt_draw_log_user ON udt_draw_log (user_id);
  `,
  // 67: Neuro Brawl (decision 398): one free for all a week (its time, size, mode, map, limits,
  // server, tournament, standing), the managers' entries (bot, left by hand, the fair draw) and
  // their switch "enter automatically" with the bot they send.
  `
  CREATE TABLE udt_brawls (
    id TEXT PRIMARY KEY,
    season INTEGER NOT NULL,
    week TEXT NOT NULL,
    status TEXT NOT NULL,
    scheduled_at TEXT NOT NULL,
    ends_at TEXT NOT NULL,
    agent_id TEXT NOT NULL,
    profile_id TEXT NOT NULL,
    size INTEGER NOT NULL,
    mode TEXT NOT NULL,
    map TEXT,
    lives INTEGER NOT NULL DEFAULT 0,
    frag_limit INTEGER NOT NULL DEFAULT 0,
    time_limit INTEGER NOT NULL,
    rate REAL NOT NULL,
    reference INTEGER NOT NULL DEFAULT 0,
    tournament_id TEXT,
    result_json TEXT,
    measured REAL,
    reason TEXT,
    created_at TEXT NOT NULL,
    decided_at TEXT
  );
  CREATE UNIQUE INDEX udt_brawls_week ON udt_brawls (season, week);
  CREATE TABLE udt_brawl_entries (
    brawl_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    bot_id TEXT,
    left_hand INTEGER NOT NULL DEFAULT 0,
    share REAL,
    drawn INTEGER,
    created_at TEXT NOT NULL,
    PRIMARY KEY (brawl_id, user_id)
  );
  CREATE INDEX udt_brawl_entries_user ON udt_brawl_entries (user_id);
  CREATE TABLE udt_brawl_prefs (
    user_id TEXT PRIMARY KEY,
    auto INTEGER NOT NULL,
    bot_id TEXT,
    updated_at TEXT NOT NULL
  );
  `,
  // 68: The Neuro Brawl takes no bets (decision 406). Bets placed on a brawl before that (its
  // tournament was a season tournament and took bets on a made-up pairing) do not count: gone,
  // like the bets of a new draw - stakes free again, no payouts.
  `
  DELETE FROM bets WHERE tournament_id IN (
    SELECT tournament_id FROM udt_brawls WHERE tournament_id IS NOT NULL
  );
  `,
];
