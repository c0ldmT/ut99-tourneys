import { blob, integer, primaryKey, real, sqliteTable, text } from 'drizzle-orm/sqlite-core';

export const users = sqliteTable('users', {
  id: text('id').primaryKey(),
  /** Discord user id, or "dev:<name>" for development logins. */
  discordId: text('discord_id').notNull().unique(),
  username: text('username').notNull(),
  /** In-game name: ASCII, unique (case-insensitive via displayKey). */
  displayName: text('display_name').notNull(),
  displayKey: text('display_key').notNull().unique(),
  avatar: text('avatar'),
  isAdmin: integer('is_admin', { mode: 'boolean' }).notNull().default(false),
  joinToken: text('join_token').notNull().unique(),
  createdAt: text('created_at').notNull(),
  lastLoginAt: text('last_login_at').notNull(),
  /** Discord direct messages from the bot (if one is configured). */
  notifyDm: integer('notify_dm', { mode: 'boolean' }).notNull().default(true),
  /** Worn shop items per slot (title, color, frame, badge, banner, fanfare). */
  lookJson: text('look_json'),
  /** The last patch note the user saw (decision 243): newer ones show once after login. */
  patchSeen: integer('patch_seen').notNull().default(0),
  /** Moderation (decision 283): may work the moderation queue. */
  isModerator: integer('is_moderator', { mode: 'boolean' }).notNull().default(false),
  /** No login until then (ISO; far in the future = for good). */
  bannedUntil: text('banned_until'),
  /** No new names, team names or chat lines until then (ISO). */
  textBanUntil: text('text_ban_until'),
  warnings: integer('warnings').notNull().default(0),
  /**
   * Last request (decision 290), written at most every 10 minutes: a session lasts 30 days, so
   * the last login says little about who still plays.
   */
  lastSeenAt: text('last_seen_at'),
});

/** Neuro shop purchases: paid with the Neuro of a season, owned for good. */
export const shopPurchases = sqliteTable('shop_purchases', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull(),
  itemId: text('item_id').notNull(),
  season: integer('season').notNull(),
  price: integer('price').notNull(),
  at: text('at').notNull(),
  /** ok; dedications: pending (waiting for an admin), approved, rejected (refunded). */
  status: text('status').notNull().default('ok'),
  /** Dedication lines. */
  dataJson: text('data_json'),
});

/**
 * Neuro ledger: bookings besides bets and shop purchases (Dream Team rewards, purchases,
 * salaries, ...). Positive amounts earn, negative ones spend; `ref` is unique (idempotent).
 */
export const neuroLedger = sqliteTable('neuro_ledger', {
  id: text('id').primaryKey(),
  season: integer('season').notNull(),
  userId: text('user_id').notNull(),
  kind: text('kind').notNull(),
  amount: integer('amount').notNull(),
  ref: text('ref').notNull().unique(),
  at: text('at').notNull(),
  metaJson: text('meta_json'),
});

export const sessions = sqliteTable('sessions', {
  /** sha256 of the cookie value. */
  idHash: text('id_hash').primaryKey(),
  userId: text('user_id').notNull(),
  createdAt: text('created_at').notNull(),
  expiresAt: text('expires_at').notNull(),
});

export const agents = sqliteTable('agents', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  tokenHash: text('token_hash').notNull().unique(),
  createdAt: text('created_at').notNull(),
  lastSeenAt: text('last_seen_at'),
  /** Last agent.hello payload (version, profiles, ...). */
  infoJson: text('info_json'),
  /** In the server pool (decision 282): automatic tournaments may take it. */
  inPool: integer('in_pool', { mode: 'boolean' }).notNull().default(true),
});

export const inventories = sqliteTable(
  'inventories',
  {
    agentId: text('agent_id').notNull(),
    profileId: text('profile_id').notNull(),
    dataJson: text('data_json').notNull(),
    scannedAt: text('scanned_at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.agentId, t.profileId] })],
);

export const tournaments = sqliteTable('tournaments', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  agentId: text('agent_id').notNull(),
  profileId: text('profile_id').notNull(),
  /** Overrides the profile's public address on the website. */
  connectAddress: text('connect_address'),
  /**
   * Server pool (decision 282): at its start the tournament takes a free server of the pool;
   * until then `agentId`/`profileId` are the preferred one, afterwards the one it runs on.
   */
  serverAuto: integer('server_auto', { mode: 'boolean' }).notNull().default(false),
  /**
   * Parallel matches (decision 291): how many servers the tournament may use at once (1 = its
   * own only). Extra servers come from the pool when it starts and play matches without players.
   */
  parallel: integer('parallel').notNull().default(1),
  /** The extra servers it plays on now: JSON `{ agentId, profileId }[]`. */
  lanesJson: text('lanes_json').notNull().default('[]'),
  settingsJson: text('settings_json').notNull(),
  botPoolJson: text('bot_pool_json').notNull(),
  /**
   * The pool is the active bots of the control center (their skill); it is fixed when the
   * bracket is seeded. Off: the stored pool (older tournaments, API clients that send one).
   */
  botsFromLibrary: integer('bots_from_library', { mode: 'boolean' }).notNull().default(false),
  /** Seeded and started by itself at `scheduledAt` (waits up to an hour for a free server). */
  autoStart: integer('auto_start', { mode: 'boolean' }).notNull().default(false),
  registrationOpen: integer('registration_open', { mode: 'boolean' }).notNull().default(true),
  scheduledAt: text('scheduled_at'),
  createdBy: text('created_by').notNull(),
  createdAt: text('created_at').notNull(),
  /** Cached projection phase ("draft" while there are no events). */
  phase: text('phase').notNull().default('draft'),
  /** "standard", or "udt" (Unreal Dream Team: managers' lineups, not in the statistics). */
  kind: text('kind').notNull().default('standard'),
  /** Dream Team tournaments: UdtEventRules (team value cap, star limit). */
  udtJson: text('udt_json'),
  /**
   * Dream Team tournaments: the season they belong to (set when made one; older ones: null, the
   * season of `createdAt`). Rewards, tickets and the table book there, the seeding needs it.
   */
  udtSeason: integer('udt_season'),
  headSeq: integer('head_seq').notNull().default(0),
  /** Discord channel: "default" (DISCORD_WEBHOOK_URL), "custom" (webhookUrl) or "off". */
  notifyMode: text('notify_mode').notNull().default('default'),
  webhookUrl: text('webhook_url'),
  /** When "registration open" was posted, and when registered players were reminded. */
  announcedAt: text('announced_at'),
  remindedAt: text('reminded_at'),
  /**
   * Season tournament: counts for the ratings and the season statistics and records of the
   * season of its first game. Lifetime statistics count every tournament.
   */
  seasonal: integer('seasonal', { mode: 'boolean' }).notNull().default(true),
  /** Created by a tournament series. */
  seriesId: text('series_id'),
});

/** Tournament series: a template that creates a tournament every n weeks before its start. */
export const series = sqliteTable('series', {
  id: text('id').primaryKey(),
  /** Name of the tournaments; {n} = number, {date} = start date. */
  name: text('name').notNull(),
  /** The tournament's fields without name and start (agent, profile, settings, bots, ...). */
  templateJson: text('template_json').notNull(),
  /** First weekday and time of the schedule (older versions; the schedule is `scheduleJson`). */
  weekday: integer('weekday').notNull(),
  time: text('time').notNull(),
  /** Weekdays, times or an hour interval (local times in SEASON_TZ), see series-time.ts. */
  scheduleJson: text('schedule_json'),
  everyWeeks: integer('every_weeks').notNull().default(1),
  /** Older versions: lead time in days (now `leadMinutes`). */
  leadDays: integer('lead_days').notNull().default(7),
  /** The tournament is created (and announced) this many minutes before its start. */
  leadMinutes: integer('lead_minutes').notNull().default(10080),
  /** A start date of the series (YYYY-MM-DD): the weeks count from it. */
  anchorDate: text('anchor_date').notNull(),
  nextNumber: integer('next_number').notNull().default(1),
  /** Start (ISO) of the last tournament created. */
  lastStart: text('last_start'),
  active: integer('active', { mode: 'boolean' }).notNull().default(true),
  createdBy: text('created_by').notNull(),
  createdAt: text('created_at').notNull(),
});

/** Bot clans: their tag is put in front of the members' names in the game. */
export const botClans = sqliteTable('bot_clans', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  nameKey: text('name_key').notNull().unique(),
  tag: text('tag').notNull(),
  color: text('color'),
  description: text('description'),
  createdAt: text('created_at').notNull(),
});

/** Website bots (bot control center). */
export const bots = sqliteTable('bots', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  nameKey: text('name_key').notNull().unique(),
  clanId: text('clan_id'),
  /** Default difficulty when the bot is added to a tournament's pool (0..7). */
  skill: real('skill').notNull().default(4),
  botClass: text('bot_class'),
  skin: text('skin'),
  face: text('face'),
  /** BotTraits (accuracy, alertness, combat style, camping, strafing, jumpy, weapon, voice). */
  traitsJson: text('traits_json').notNull(),
  /** BotPersonality of the website: talk, lines, rivals (by user/bot id). */
  personalityJson: text('personality_json').notNull(),
  bio: text('bio'),
  color: text('color'),
  active: integer('active', { mode: 'boolean' }).notNull().default(true),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
  /** Unreal Dream Team: the manager who made the bot (not in the control center, inactive). */
  udtOwner: text('udt_owner'),
  /** How it was made: "starter" (later: scouting, blueprint, ...). */
  udtOrigin: text('udt_origin'),
});

/** Seasons, numbered from 1; dates are days (YYYY-MM-DD) in the season time zone, inclusive. */
export const seasons = sqliteTable('seasons', {
  number: integer('number').primaryKey(),
  startDate: text('start_date').notNull(),
  endDate: text('end_date').notNull(),
  /** Rating settings of the season (frozen when it ends). */
  ratingJson: text('rating_json').notNull(),
  /** Betting settings of the season (start balance, rescue floor); null: the defaults. */
  bettingJson: text('betting_json'),
  /** Set when an admin ended the season before its last day ("end now"). */
  endedAt: text('ended_at'),
  createdAt: text('created_at').notNull(),
});

/** Website settings: one JSON value per key (e.g. "rating"). */
export const settings = sqliteTable('settings', {
  key: text('key').primaryKey(),
  valueJson: text('value_json').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export const teams = sqliteTable('teams', {
  id: text('id').primaryKey(),
  tournamentId: text('tournament_id').notNull(),
  name: text('name').notNull(),
  nameKey: text('name_key').notNull(),
  tag: text('tag'),
  captainId: text('captain_id').notNull(),
  inviteCode: text('invite_code').notNull().unique(),
  createdAt: text('created_at').notNull(),
});

export const registrations = sqliteTable(
  'registrations',
  {
    tournamentId: text('tournament_id').notNull(),
    userId: text('user_id').notNull(),
    createdAt: text('created_at').notNull(),
    /** Team tournaments: null = solo player (drawn into a team before seeding). */
    teamId: text('team_id'),
    sub: integer('sub', { mode: 'boolean' }).notNull().default(false),
  },
  (t) => [primaryKey({ columns: [t.tournamentId, t.userId] })],
);

export const watchers = sqliteTable(
  'watchers',
  {
    tournamentId: text('tournament_id').notNull(),
    userId: text('user_id').notNull(),
    createdAt: text('created_at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.tournamentId, t.userId] })],
);

export const events = sqliteTable(
  'events',
  {
    tournamentId: text('tournament_id').notNull(),
    seq: integer('seq').notNull(),
    type: text('type').notNull(),
    at: text('at').notNull(),
    json: text('json').notNull(),
  },
  (t) => [primaryKey({ columns: [t.tournamentId, t.seq] })],
);

/** Bets with Neuro (virtual currency, per season); settled from the event log. */
export const bets = sqliteTable('bets', {
  id: text('id').primaryKey(),
  season: integer('season').notNull(),
  tournamentId: text('tournament_id').notNull(),
  matchId: text('match_id').notNull(),
  kind: text('kind').notNull(),
  /** A bet of a user or of a bot of the control center (exactly one is set). */
  userId: text('user_id'),
  botId: text('bot_id'),
  pick: text('pick').notNull(),
  amount: integer('amount').notNull(),
  allIn: integer('all_in', { mode: 'boolean' }).notNull().default(false),
  placedAt: text('placed_at').notNull(),
});

/** Rescues: Neuro topped up to the season's floor before a bet. */
export const betBailouts = sqliteTable('bet_bailouts', {
  id: text('id').primaryKey(),
  season: integer('season').notNull(),
  userId: text('user_id'),
  botId: text('bot_id'),
  amount: integer('amount').notNull(),
  at: text('at').notNull(),
});

// --- Unreal Dream Team ------------------------------------------------------------------------

/** A manager's team of a season (name and tag in front of the bots' names in the game). */
export const udtTeams = sqliteTable(
  'udt_teams',
  {
    season: integer('season').notNull(),
    userId: text('user_id').notNull(),
    name: text('name').notNull(),
    nameKey: text('name_key').notNull(),
    tag: text('tag').notNull(),
    tagKey: text('tag_key').notNull(),
    createdAt: text('created_at').notNull(),
    /** Scrap from duplicates and removed traits; crafting spends it. */
    scrap: integer('scrap').notNull().default(0),
    /** The manager's switch: enter open Dream Team tournaments automatically when possible. */
    autoEnter: integer('auto_enter', { mode: 'boolean' }).notNull().default(false),
    /** Unused since decision 239 (the focus is per bot: `udt_roster.mh_focus`). */
    mhFocus: integer('mh_focus').notNull().default(0),
    /** The trophy room's crest `{ shape, color }` (migration 51, decision 266). */
    crestJson: text('crest_json'),
    /** Rest automatically before a draw `{ on, target, daily }` (migration 63, decision 372). */
    autoRestJson: text('auto_rest_json'),
  },
  (t) => [primaryKey({ columns: [t.season, t.userId] })],
);

/** Bots of the managers: one owner per bot and season. Slots 1..5 (lineups), bench 1..2. */
export const udtRoster = sqliteTable(
  'udt_roster',
  {
    season: integer('season').notNull(),
    botId: text('bot_id').notNull(),
    userId: text('user_id').notNull(),
    price: integer('price').notNull(),
    acquiredAt: text('acquired_at').notNull(),
    starter: integer('starter', { mode: 'boolean' }).notNull().default(false),
    dmSlot: integer('dm_slot'),
    mhSlot: integer('mh_slot'),
    bench: integer('bench'),
    stamina: integer('stamina').notNull().default(100),
    xp: integer('xp').notNull().default(0),
    /** Dream Team games played this season (for the graduation). */
    games: integer('games').notNull().default(0),
    /** Salary not paid: cannot play until a market day collects `salaryDue`. */
    striking: integer('striking', { mode: 'boolean' }).notNull().default(false),
    /** Salary owed (weeks not paid): collected on the next market day that can, or on a sale. */
    salaryDue: integer('salary_due').notNull().default(0),
    /** Monster Hunt focus: -2 hunter … 0 standard … 2 sprinter (decision 239). */
    mhFocus: integer('mh_focus').notNull().default(0),
    /** Settling in (migration 54, decision 269): games for this team (a trade starts again). */
    settleGames: integer('settle_games').notNull().default(0),
    /** A settled bought bot's prestige points per stat (`PrestigeAlloc`). */
    prestigeJson: text('prestige_json').notNull().default('{}'),
    /** A loan (migration 55, decision 270): the market day it goes back, the fee paid. */
    loanUntil: text('loan_until'),
    loanFee: integer('loan_fee').notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.season, t.botId] })],
);

/**
 * Every change of a roster bot's stamina (migration 63, decision 371): games (-), challenges (-),
 * market days (+), rest bought by hand or automatically (+). `ref`: the tournament or the day.
 */
export const udtStaminaLog = sqliteTable('udt_stamina_log', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  season: integer('season').notNull(),
  userId: text('user_id').notNull(),
  botId: text('bot_id').notNull(),
  at: text('at').notNull(),
  delta: integer('delta').notNull(),
  after: integer('after').notNull(),
  /** game | challenge | day | rest | auto */
  reason: text('reason').notNull(),
  ref: text('ref'),
  /** Games played (game, challenge). */
  games: integer('games'),
});

/** Market days done (one per day in SEASON_TZ) with the economy index of the day. */
export const udtDays = sqliteTable('udt_days', {
  day: text('day').primaryKey(),
  season: integer('season').notNull(),
  economyIndex: real('economy_index').notNull(),
  doneAt: text('done_at').notNull(),
});

/** Market value of every bot per market day (history for the charts). */
export const udtValues = sqliteTable(
  'udt_values',
  {
    botId: text('bot_id').notNull(),
    day: text('day').notNull(),
    value: integer('value').notNull(),
  },
  (t) => [primaryKey({ columns: [t.botId, t.day] })],
);

/**
 * A team per market day (decision 244): money, roster and strength after the market day, for
 * analyses of the economy over a season.
 */
export const udtTeamDays = sqliteTable(
  'udt_team_days',
  {
    day: text('day').notNull(),
    season: integer('season').notNull(),
    userId: text('user_id').notNull(),
    ai: integer('ai', { mode: 'boolean' }).notNull(),
    /** Counted for the economy index (a bet or a Dream Team action in the last 7 days). */
    active: integer('active', { mode: 'boolean' }).notNull(),
    /** Wallet balance (open stakes included) and the open stakes. */
    cash: integer('cash').notNull(),
    staked: integer('staked').notNull(),
    /** What the roster cost (book value) and its market value. */
    book: integer('book').notNull(),
    rosterValue: integer('roster_value').notNull(),
    salaryWeek: integer('salary_week').notNull(),
    salaryDue: integer('salary_due').notNull(),
    roster: integer('roster').notNull(),
    striking: integer('striking').notNull(),
    /** Mean effective skill of the five best bots (the team's strength). */
    top5Skill: real('top5_skill').notNull(),
    traits: integer('traits').notNull(),
    /** Unused blueprints. */
    blueprints: integer('blueprints').notNull(),
  },
  (t) => [primaryKey({ columns: [t.day, t.userId] })],
);

/** A roster bot per market day (decision 244): its development, value and stamina. */
export const udtBotDays = sqliteTable(
  'udt_bot_days',
  {
    day: text('day').notNull(),
    season: integer('season').notNull(),
    botId: text('bot_id').notNull(),
    userId: text('user_id').notNull(),
    /** "bought" or the origin of a bot the team made (starter, blueprint, talent, apprentice). */
    origin: text('origin').notNull(),
    skill: real('skill').notNull(),
    /** Skill and value score with the traits (what the game gets). */
    effSkill: real('eff_skill').notNull(),
    valueScore: real('value_score').notNull(),
    level: integer('level').notNull(),
    xp: integer('xp').notNull(),
    pointsSpent: integer('points_spent').notNull(),
    /** Exact potential of a bot the team made (null: bought). */
    potential: integer('potential'),
    value: integer('value').notNull(),
    capValue: integer('cap_value').notNull(),
    price: integer('price').notNull(),
    salary: integer('salary').notNull(),
    stamina: integer('stamina').notNull(),
    form: text('form').notNull(),
    phase: text('phase'),
    games: integer('games').notNull(),
    dmSlot: integer('dm_slot'),
    bench: integer('bench'),
    striking: integer('striking', { mode: 'boolean' }).notNull(),
    /** Trait codes on the bot, space separated. */
    traitCodes: text('trait_codes').notNull(),
  },
  (t) => [primaryKey({ columns: [t.day, t.botId] })],
);

/** Bots on offer from a market day until the next one. */
export const udtOffers = sqliteTable(
  'udt_offers',
  {
    day: text('day').notNull(),
    botId: text('bot_id').notNull(),
    minPrice: integer('min_price').notNull(),
    /** Demand factor in the value (>1 in demand, <1 cheaper after unsold days). */
    demand: real('demand').notNull().default(1),
  },
  (t) => [primaryKey({ columns: [t.day, t.botId] })],
);

/** Hidden bids for an offer; resolved on the next market day (won, lost, refunded). */
export const udtBids = sqliteTable('udt_bids', {
  id: text('id').primaryKey(),
  day: text('day').notNull(),
  botId: text('bot_id').notNull(),
  userId: text('user_id').notNull(),
  amount: integer('amount').notNull(),
  status: text('status').notNull().default('open'),
  createdAt: text('created_at').notNull(),
});

/** Managers signed up for a Dream Team tournament. */
export const udtEntries = sqliteTable(
  'udt_entries',
  {
    tournamentId: text('tournament_id').notNull(),
    userId: text('user_id').notNull(),
    createdAt: text('created_at').notNull(),
    /** High stakes: the ticket paid on entering (0: none), refunded on leaving or calling off. */
    ticket: integer('ticket').notNull().default(0),
    ticketRef: text('ticket_ref'),
  },
  (t) => [primaryKey({ columns: [t.tournamentId, t.userId] })],
);

/**
 * Bots a manager picked for one cup or challenge (decision 383), in order: they play first,
 * missing places come from the lineup. `ref` is "cup:<tournament id>" or "challenge:<id>".
 */
export const udtPicks = sqliteTable(
  'udt_picks',
  {
    userId: text('user_id').notNull(),
    ref: text('ref').notNull(),
    season: integer('season').notNull(),
    botsJson: text('bots_json').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.ref] })],
);

/**
 * Cups a manager left by hand (decision 390): the switch "enter automatically" does not enter
 * them again. Rows of cups no longer open are removed by the sign-up sweep.
 */
export const udtAutoSkips = sqliteTable(
  'udt_auto_skips',
  {
    userId: text('user_id').notNull(),
    tournamentId: text('tournament_id').notNull(),
    createdAt: text('created_at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.tournamentId] })],
);

/**
 * The draws of Dream Team cups (decision 392): one row per human entry that could play, with
 * the fair share the draw gave it (places / such entries, at most 1) and whether it was drawn.
 * The sums over the season's seeded cups order the next draw (furthest behind first).
 */
export const udtDrawLog = sqliteTable(
  'udt_draw_log',
  {
    tournamentId: text('tournament_id').notNull(),
    userId: text('user_id').notNull(),
    share: real('share').notNull(),
    drawn: integer('drawn', { mode: 'boolean' }).notNull(),
    createdAt: text('created_at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.tournamentId, t.userId] })],
);

/** Neuro Brawl (decision 398): one a week per season. */
export const udtBrawls = sqliteTable('udt_brawls', {
  id: text('id').primaryKey(),
  season: integer('season').notNull(),
  week: text('week').notNull(),
  /** open (sign-up), locked (tournament made), played, void. */
  status: text('status').notNull(),
  scheduledAt: text('scheduled_at').notNull(),
  endsAt: text('ends_at').notNull(),
  agentId: text('agent_id').notNull(),
  profileId: text('profile_id').notNull(),
  size: integer('size').notNull(),
  mode: text('mode').notNull(),
  map: text('map'),
  lives: integer('lives').notNull().default(0),
  fragLimit: integer('frag_limit').notNull().default(0),
  timeLimit: integer('time_limit').notNull(),
  rate: real('rate').notNull(),
  /** The reference net worth of the prizes (index × indexRef at the lock). */
  reference: integer('reference').notNull().default(0),
  tournamentId: text('tournament_id'),
  resultJson: text('result_json'),
  /** Deaths per bot and minute the game measured (calibration). */
  measured: real('measured'),
  reason: text('reason'),
  createdAt: text('created_at').notNull(),
  decidedAt: text('decided_at'),
});

export const udtBrawlEntries = sqliteTable(
  'udt_brawl_entries',
  {
    brawlId: text('brawl_id').notNull(),
    userId: text('user_id').notNull(),
    /** The bot it sends (null: its strongest that can play). */
    botId: text('bot_id'),
    /** Left by hand: "enter automatically" keeps out of this brawl. */
    leftHand: integer('left_hand', { mode: 'boolean' }).notNull().default(false),
    /** The fair draw at the lock (players only): share and whether it got a place. */
    share: real('share'),
    drawn: integer('drawn', { mode: 'boolean' }),
    createdAt: text('created_at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.brawlId, t.userId] })],
);

export const udtBrawlPrefs = sqliteTable('udt_brawl_prefs', {
  userId: text('user_id').primaryKey(),
  auto: integer('auto', { mode: 'boolean' }).notNull(),
  botId: text('bot_id'),
  updatedAt: text('updated_at').notNull(),
});

/**
 * Trait cards of a season: in the manager's inventory (`botId` null) or on one of their roster
 * bots. A bot sold to the market loses its traits.
 */
export const udtTraits = sqliteTable('udt_traits', {
  id: text('id').primaryKey(),
  season: integer('season').notNull(),
  userId: text('user_id').notNull(),
  code: text('code').notNull(),
  botId: text('bot_id'),
  /** Gun nut: the favourite weapon chosen when it was put on the bot. */
  weapon: text('weapon'),
  /** "pack", "craft", "blueprint" (a start trait) or "workshop" (decision 255). */
  source: text('source').notNull(),
  createdAt: text('created_at').notNull(),
  assignedAt: text('assigned_at'),
});

/** Boxes opened per kind and season, and since the last epic / legendary (pity). */
export const udtPity = sqliteTable(
  'udt_pity',
  {
    season: integer('season').notNull(),
    userId: text('user_id').notNull(),
    box: text('box').notNull(),
    sinceEpic: integer('since_epic').notNull().default(0),
    sinceLegendary: integer('since_legendary').notNull().default(0),
    opened: integer('opened').notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.season, t.userId, t.box] })],
);

/**
 * Trade offers between managers: the proposer gives bots and Neuro and asks for bots and Neuro.
 * Status open, accepted, declined, withdrawn, expired or void (a bot left a roster).
 */
export const udtTrades = sqliteTable('udt_trades', {
  id: text('id').primaryKey(),
  season: integer('season').notNull(),
  fromUser: text('from_user').notNull(),
  toUser: text('to_user').notNull(),
  /** Bot ids the proposer gives (JSON array). */
  giveJson: text('give_json').notNull(),
  /** Bot ids the proposer asks for (JSON array). */
  takeJson: text('take_json').notNull(),
  giveNeuro: integer('give_neuro').notNull().default(0),
  takeNeuro: integer('take_neuro').notNull().default(0),
  /** Market value of each side when the offer was made (bots + Neuro). */
  giveValue: integer('give_value').notNull(),
  takeValue: integer('take_value').notNull(),
  feeFrom: integer('fee_from').notNull().default(0),
  feeTo: integer('fee_to').notNull().default(0),
  message: text('message'),
  status: text('status').notNull().default('open'),
  reason: text('reason'),
  createdAt: text('created_at').notNull(),
  expiresAt: text('expires_at').notNull(),
  decidedAt: text('decided_at'),
});

/**
 * Dream Team challenges (decision 334): a manager challenges another manager's team (or, open,
 * everybody or their league tier) to a match at a fixed start in the challenge window. Status:
 * pending (stake of the challenger held), accepted (both held), declined, withdrawn, expired,
 * countered (replaced by a counter offer), void; the match itself follows (locked, played).
 */
export const udtChallenges = sqliteTable('udt_challenges', {
  id: text('id').primaryKey(),
  season: integer('season').notNull(),
  fromUser: text('from_user').notNull(),
  /** The challenged manager; null while an open challenge waits for a taker. */
  toUser: text('to_user'),
  /** Open challenges: 'all' or 'tier' (the challenger's league tier, `openTier`). */
  openScope: text('open_scope'),
  openTier: integer('open_tier'),
  status: text('status').notNull().default('pending'),
  mode: text('mode').notNull(),
  teamSize: integer('team_size').notNull(),
  bestOf: integer('best_of').notNull(),
  /** A map of the pool; null: the vote (best of 3/5: the loser picks). */
  map: text('map'),
  /** Monster Hunt: normal, hard or nightmare. */
  hardness: text('hardness'),
  /** Per team; 0 is a friendly. */
  stake: integer('stake').notNull().default(0),
  feePct: integer('fee_pct').notNull().default(0),
  scheduledAt: text('scheduled_at').notNull(),
  /** End of the time the challenge keeps its server. */
  endsAt: text('ends_at').notNull(),
  agentId: text('agent_id'),
  tournamentId: text('tournament_id'),
  counterOf: text('counter_of'),
  rematchOf: text('rematch_of'),
  /** 1 for a challenge, +1 per counter offer (at most 3). */
  round: integer('round').notNull().default(1),
  message: text('message'),
  reason: text('reason'),
  winnerUser: text('winner_user'),
  createdAt: text('created_at').notNull(),
  expiresAt: text('expires_at').notNull(),
  answeredAt: text('answered_at'),
  decidedAt: text('decided_at'),
});

/**
 * Bots a manager made (starter, scouted talent, apprentice of a mentor): potential (highest
 * skill), development points spent, the mentor.
 */
export const udtBots = sqliteTable('udt_bots', {
  botId: text('bot_id').primaryKey(),
  season: integer('season').notNull(),
  /** The manager who owns the bot now (own bots can be traded). */
  userId: text('user_id').notNull(),
  /** The manager who made it (licences, breeder); null in rows older than migration 38. */
  madeBy: text('made_by'),
  /** "starter", "academy", "apprentice" or "blueprint". */
  origin: text('origin').notNull(),
  potential: integer('potential').notNull(),
  /**
   * What the manager sees of the potential before level 5 (two steps, drawn when made; the scout
   * report's for talents). Null for older bots: `potentialWindow` from the id.
   */
  windowLo: integer('window_lo'),
  windowHi: integer('window_hi'),
  pointsSpent: integer('points_spent').notNull().default(0),
  mentorId: text('mentor_id'),
  /** The season of the mentor's lesson (a keeper's apprenticeship stays in its old season). */
  mentorSeason: integer('mentor_season'),
  createdAt: text('created_at').notNull(),
  /** "own", "nominated" (by the manager), "graduated" (into the library) or "rejected". */
  status: text('status').notNull().default('own'),
  nominatedAt: text('nominated_at'),
  graduatedAt: text('graduated_at'),
  /** Graduated with honours (level 10). */
  honours: integer('honours', { mode: 'boolean' }).notNull().default(false),
  /** The manager used the one free renaming. */
  renamed: integer('renamed', { mode: 'boolean' }).notNull().default(false),
  /** The one breakthrough happened (potential and skill +1, values cut). */
  breakthrough: integer('breakthrough', { mode: 'boolean' }).notNull().default(false),
  /** The season the bot came from as a keeper (its newest keep); null: made this season. */
  keptFrom: integer('kept_from'),
  /** Prestige (migration 49, decision 262): points per stat this season (`PrestigeAlloc`). */
  prestigeJson: text('prestige_json').notNull().default('{}'),
  /** Prestige points bought with Neuro this season. */
  prestigeBought: integer('prestige_bought').notNull().default(0),
  stars: integer('stars').notNull().default(0),
  /** Ascended (Godlike+) this season. */
  ascended: integer('ascended', { mode: 'boolean' }).notNull().default(false),
  /** Stages of past seasons as marks: `{ season, stage, stars }[]` (yearbook, hall of fame). */
  marksJson: text('marks_json').notNull().default('[]'),
  /** A talent's hidden trait (migration 52, decision 267) and when it came free (level 10). */
  anlage: text('anlage'),
  anlageAt: text('anlage_at'),
  /** Came free, not told yet (migration 53, decision 268): 1 inventory, 2 scrap. */
  anlageNews: integer('anlage_news').notNull().default(0),
  /** An apprentice's signature inherited from its mentor for this season (migration 56, 273). */
  signatureJson: text('signature_json'),
});

/** A library bot's signature for good (migration 56, decision 273; `Signature` as JSON). */
export const udtSignatures = sqliteTable('udt_signatures', {
  botId: text('bot_id').primaryKey(),
  signatureJson: text('signature_json').notNull(),
  updatedAt: text('updated_at').notNull(),
});

/** Seasons whose signatures were drawn (once, on its first market day after the update). */
export const udtSignatureRuns = sqliteTable('udt_signature_runs', {
  season: integer('season').primaryKey(),
  doneAt: text('done_at').notNull(),
  drawn: integer('drawn').notNull(),
});

/** Club upgrades of a manager per season (migration 50, decision 264). */
export const udtClub = sqliteTable(
  'udt_club',
  {
    season: integer('season').notNull(),
    userId: text('user_id').notNull(),
    /** "training", "physio" or "scouting" (`ClubUpgrade`). */
    kind: text('kind').notNull(),
    boughtAt: text('bought_at').notNull(),
    /** Level of the building (migration 51, decision 266). */
    level: integer('level').notNull().default(1),
    /** The fan shop: Neuro it brought in. */
    earned: integer('earned').notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.season, t.userId, t.kind] })],
);

/**
 * Keepers: own bots a manager keeps at the end of `season` for the next one (at most
 * `udt.keepers.max`); `appliedAt` once the bot moved over (the team was founded again).
 */
export const udtKeepers = sqliteTable(
  'udt_keepers',
  {
    season: integer('season').notNull(),
    userId: text('user_id').notNull(),
    botId: text('bot_id').notNull(),
    chosenAt: text('chosen_at').notNull(),
    appliedAt: text('applied_at'),
  },
  (t) => [primaryKey({ columns: [t.season, t.botId] })],
);

/** The manager's latest scout report (three talents) of a season. */
export const udtScouts = sqliteTable(
  'udt_scouts',
  {
    season: integer('season').notNull(),
    userId: text('user_id').notNull(),
    talentsJson: text('talents_json').notNull(),
    reportJson: text('report_json').notNull(),
    createdAt: text('created_at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.season, t.userId] })],
);

/** Blueprints from packs (blanks, signature blueprints); used when a bot is built from one. */
export const udtBlueprints = sqliteTable('udt_blueprints', {
  id: text('id').primaryKey(),
  season: integer('season').notNull(),
  userId: text('user_id').notNull(),
  rarity: text('rarity').notNull(),
  createdAt: text('created_at').notNull(),
  usedAt: text('used_at'),
  botId: text('bot_id'),
  /** "pack" (counts towards the limit) or "gift" (an apology or prize, outside the limit). */
  source: text('source').notNull().default('pack'),
});

/** Messages a user sees once after logging in (a modal), e.g. an apology with a gift. */
export const userNotices = sqliteTable('user_notices', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull(),
  kind: text('kind').notNull(),
  dataJson: text('data_json'),
  createdAt: text('created_at').notNull(),
  seenAt: text('seen_at'),
});

/** Retired bots (hall of fame) with their career when they retired. */
export const udtHall = sqliteTable('udt_hall', {
  botId: text('bot_id').primaryKey(),
  name: text('name').notNull(),
  season: integer('season'),
  retiredAt: text('retired_at').notNull(),
  careerJson: text('career_json').notNull(),
});

/** AI managers of the Dream Team: a website user ("ai:<n>") with a personality. */
export const udtAi = sqliteTable('udt_ai', {
  userId: text('user_id').primaryKey(),
  n: integer('n').notNull(),
  /** "saver", "gambler", "tactician" or "breeder". */
  personality: text('personality').notNull(),
  createdAt: text('created_at').notNull(),
});

/** Replays of games (Monster Hunt: runs, else run 0): feed and timeline as deflated JSON. */
export const gameReplays = sqliteTable(
  'game_replays',
  {
    tournamentId: text('tournament_id').notNull(),
    matchId: text('match_id').notNull(),
    game: integer('game').notNull(),
    run: integer('run').notNull().default(0),
    createdAt: text('created_at').notNull(),
    data: blob('data', { mode: 'buffer' }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.tournamentId, t.matchId, t.game, t.run] })],
);

/** Dream Team league clubs: a manager's (for good, `userId`) or an AI club (`userId` null). */
export const leagueClubs = sqliteTable('league_clubs', {
  id: text('id').primaryKey(),
  userId: text('user_id').unique(),
  name: text('name').notNull(),
  tag: text('tag').notNull(),
  /** Seed of an AI club's bots, profile and strength factor. */
  seed: text('seed').notNull(),
  createdAt: text('created_at').notNull(),
});

/** A season's league: its plan (evenings, relegation and final four days) and state. */
export const leagueRuns = sqliteTable('league_runs', {
  season: integer('season').primaryKey(),
  /** A test league started in a running season (L-E9). */
  test: integer('test', { mode: 'boolean' }).notNull().default(false),
  /** "running", "done" or "aborted". */
  status: text('status').notNull(),
  tiers: integer('tiers').notNull(),
  size: integer('size').notNull(),
  perEvening: integer('per_evening').notNull(),
  /** { evenings: [day, matchdays[]][], relegation: day, final: day, slotTime } */
  planJson: text('plan_json').notNull(),
  tableMoney: integer('table_money', { mode: 'boolean' }).notNull().default(true),
  placement: text('placement').notNull().default('cup'),
  /** The final four's winner (club id). */
  champion: text('champion'),
  startedAt: text('started_at').notNull(),
  endedAt: text('ended_at'),
  /** Per tier the AI clubs' band (`LeagueBand[]`, decisions 251, 252). */
  bandJson: text('band_json').notNull().default('[]'),
});

/** The clubs of a season's league: tier, the AI club's strength now, the final table. */
export const leagueSeasons = sqliteTable(
  'league_seasons',
  {
    season: integer('season').notNull(),
    clubId: text('club_id').notNull(),
    tier: integer('tier').notNull(),
    strength: real('strength'),
    place: integer('place'),
    nextTier: integer('next_tier'),
    finalPlace: integer('final_place'),
    points: integer('points').notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.season, t.clubId] })],
);

/**
 * League games: matchdays ("league"), relegation and final four ties ("relegation", "semi",
 * "final", "third"; best of three). A game with a manager's club is played (`real`, its own
 * tournament), AI against AI is simulated (shown from `revealAt`). Status scheduled, played,
 * simulated, forfeit or void.
 */
export const leagueFixtures = sqliteTable('league_fixtures', {
  id: text('id').primaryKey(),
  season: integer('season').notNull(),
  tier: integer('tier').notNull(),
  matchday: integer('matchday').notNull(),
  kind: text('kind').notNull(),
  leg: integer('leg').notNull().default(0),
  home: text('home').notNull(),
  away: text('away').notNull(),
  /** The league evening (date in the season time zone) and the planned kick-off. */
  day: text('day').notNull(),
  scheduledAt: text('scheduled_at').notNull(),
  /** The home club's map (played games). */
  map: text('map'),
  real: integer('real', { mode: 'boolean' }).notNull().default(false),
  tournamentId: text('tournament_id'),
  status: text('status').notNull().default('scheduled'),
  homeFrags: integer('home_frags'),
  awayFrags: integer('away_frags'),
  overtime: integer('overtime', { mode: 'boolean' }).notNull().default(false),
  winner: text('winner'),
  /** Games won per side (a best of three; a league game 1:0). */
  homeWins: integer('home_wins'),
  awayWins: integer('away_wins'),
  revealAt: text('reveal_at'),
  /** Moved to a later evening this often (the server was not free). */
  postponed: integer('postponed').notNull().default(0),
});

/**
 * Feedback of the players (decision 245): a season survey (`kind` "survey", one per user and
 * season, answers by question id) or a note at any time (`kind` "note", an area and a text).
 */
export const feedback = sqliteTable('feedback', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull(),
  season: integer('season'),
  kind: text('kind').notNull(),
  area: text('area'),
  /** Survey answers: question id -> scale (1-5) or option. */
  answersJson: text('answers_json').notNull().default('{}'),
  /** Free texts: survey "best", "worst", "wish"; a note "text". */
  textsJson: text('texts_json').notNull().default('{}'),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

/**
 * Tournament presets (decision 325): an admin's own form settings (server, tempo, bracket, rules,
 * Discord, Dream Team rules) without name, date and series schedule; names unique per admin.
 */
export const tournamentPresets = sqliteTable('tournament_presets', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull(),
  name: text('name').notNull(),
  nameKey: text('name_key').notNull(),
  /** The template of the form (`TemplateBody` without bots). */
  bodyJson: text('body_json').notNull(),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

/** Season surveys an admin opened (open while `closedAt` is null). */
export const feedbackSurveys = sqliteTable('feedback_surveys', {
  season: integer('season').primaryKey(),
  openedAt: text('opened_at').notNull(),
  closedAt: text('closed_at'),
});

/**
 * Moderation queue (decision 283): a player's text the filter flagged or players reported. One
 * open item per text (kind + ref); `kind`: name, udt-team, udt-bot, bot-lines, team, trade.
 */
export const moderationItems = sqliteTable('moderation_items', {
  id: text('id').primaryKey(),
  kind: text('kind').notNull(),
  /** What the text belongs to: user id, bot id, "<tournament>/<team>", trade id. */
  ref: text('ref').notNull(),
  /** Who wrote it. */
  userId: text('user_id'),
  text: text('text').notNull(),
  /** filter (flagged when saved), report, scan (existing texts checked). */
  source: text('source').notNull(),
  /** The list entry that matched. */
  term: text('term'),
  reports: integer('reports').notNull().default(0),
  /** open, ok (left as it is), reset (replaced). */
  status: text('status').notNull().default('open'),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
  decidedBy: text('decided_by'),
  decidedAt: text('decided_at'),
});

export const moderationReports = sqliteTable(
  'moderation_reports',
  {
    itemId: text('item_id').notNull(),
    userId: text('user_id').notNull(),
    reason: text('reason').notNull(),
    createdAt: text('created_at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.itemId, t.userId] })],
);

/** What moderators did (audit log). */
export const moderationLog = sqliteTable('moderation_log', {
  id: text('id').primaryKey(),
  at: text('at').notNull(),
  byUser: text('by_user'),
  /** ok, reset, warn, text-ban, ban, unban, report-ok, lists, scan, moderator. */
  action: text('action').notNull(),
  targetUser: text('target_user'),
  kind: text('kind'),
  ref: text('ref'),
  detailJson: text('detail_json'),
});
