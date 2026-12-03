/**
 * "How it works" per page (decisions 327–329): one sentence, fact chips, three to five steps and
 * sections to unfold. Every value is an i18n key; the page passes the numbers (`params`). A
 * section can be opened directly (`Guides.open(page, section)`), e.g. stamina on My team.
 */

/** A paragraph of a section: its text, optionally a bold lead-in; `needs` a param to show. */
export interface GuidePara {
  key: string;
  title?: string;
  needs?: string;
}

export interface GuideSection {
  id: string;
  title: string;
  paras: GuidePara[];
}

export interface GuideStep {
  title: string;
  text: string;
  /** A page that does the step. */
  link?: string;
}

export interface GuideDef {
  /** Dream Team pages in violet, the others in cyan. */
  area: 'udt' | 'play' | 'admin';
  title: string;
  lead: string;
  facts: string[];
  steps: GuideStep[];
  more?: GuideSection[];
}

const g = (id: string) => (k: string) => `guide.${id}.${k}`;
const p = (key: string, title?: string, needs?: string): GuidePara => ({
  key,
  ...(title ? { title } : {}),
  ...(needs ? { needs } : {}),
});
/** Title, lead, `facts` facts and `steps` steps of a guide under `guide.<id>.*`. */
function base(id: string, area: GuideDef['area'], facts: number, steps: number, lead?: string) {
  const k = g(id);
  return {
    area,
    title: k('title'),
    lead: lead ?? k('lead'),
    facts: Array.from({ length: facts }, (_, i) => k(`f${i + 1}`)),
    steps: Array.from({ length: steps }, (_, i) => ({
      title: k(`s${i + 1}`),
      text: k(`s${i + 1}d`),
    })),
  };
}

export const GUIDES = {
  // --- Dream Team (decision 327)
  dt: {
    ...base('dt', 'udt', 4, 5),
    more: [
      {
        id: 'ways',
        title: 'udt.help.bots.title',
        paras: (['market', 'academy', 'packs', 'trades'] as const).map((w) =>
          p(`udt.help.way.${w}.text`, `udt.help.way.${w}.title`),
        ),
      },
      { id: 'roster', title: 'guide.dt.mRoster', paras: [p('udt.help.bots.roster')] },
      { id: 'neuro', title: 'udt.help.neuro.title', paras: [p('udt.help.neuro.text')] },
    ],
  },
  team: {
    ...base('team', 'udt', 4, 4),
    more: [
      {
        id: 'stamina',
        title: 'udt.staminaHelp.title',
        paras: ['loss', 'rest', 'tired', 'draw', 'bench', 'traits', 'buy', 'auto'].map((x) =>
          p(`udt.staminaHelp.${x}`),
        ),
      },
      { id: 'points', title: 'guide.team.mPoints', paras: [p('udt.points.explain')] },
      {
        // The bot card (decision 441): what each of its rows says.
        id: 'card',
        title: 'guide.team.mCard',
        paras: ['head', 'level', 'slots', 'stamina'].map((x) => p(`guide.team.card.${x}`)),
      },
    ],
  },
  league: {
    ...base('league', 'udt', 4, 4),
    more: [
      { id: 'scoring', title: 'guide.league.mScoring', paras: [p('league.scoringText')] },
      {
        // Who runs a club (decision 438): a human, an AI manager, or nobody (a placeholder team).
        id: 'who',
        title: 'guide.league.mWho',
        paras: [
          p('league.who.human', 'league.manager'),
          p('league.who.ai', 'league.aiManager'),
          p('league.who.fill', 'league.fill'),
          p('league.who.join'),
          p('league.who.sim'),
        ],
      },
      {
        id: 'games',
        title: 'guide.league.mGames',
        paras: [p('league.serverHint'), p('league.conferenceHint'), p('league.fallback')],
      },
    ],
  },
  packs: {
    ...base('packs', 'udt', 4, 4),
    more: [
      { id: 'craft', title: 'udt.tab.craft', paras: [p('udt.packs.craftText')] },
      { id: 'workshop', title: 'udt.tab.workshop', paras: [p('udt.workshop.text')] },
      { id: 'mod', title: 'guide.packs.mMod', paras: [p('udt.packs.mod')] },
    ],
  },
  cups: {
    ...base('cups', 'udt', 4, 4),
    more: [
      { id: 'auto', title: 'guide.cups.mAuto', paras: [p('udt.events.autoHint')] },
      { id: 'limits', title: 'guide.cups.mLimits', paras: [p('guide.cups.mLimitsd')] },
      { id: 'draw', title: 'guide.cups.mDraw', paras: [p('guide.cups.mDrawd')] },
    ],
  },
  brawl: {
    ...base('brawl', 'udt', 4, 4),
    more: [
      { id: 'limits', title: 'guide.brawl.mLimits', paras: [p('guide.brawl.mLimitsd')] },
      { id: 'prizes', title: 'guide.brawl.mPrizes', paras: [p('udt.brawl.prizeRule')] },
      { id: 'lms', title: 'guide.brawl.mLms', paras: [p('guide.brawl.mLmsd')] },
    ],
  },
  market: {
    ...base('market', 'udt', 4, 4, 'udt.market.intro'),
    more: [
      { id: 'price', title: 'guide.market.mPrice', paras: [p('udt.market.surcharge')] },
      { id: 'loan', title: 'guide.market.mLoan', paras: [p('udt.market.loanText')] },
      { id: 'legend', title: 'udt.market.legendLink', paras: [p('udt.market.legend')] },
    ],
  },
  trades: {
    ...base('trades', 'udt', 3, 4, 'udt.trades.lead'),
    more: [
      {
        id: 'rules',
        title: 'guide.trades.mRules',
        paras: [p('udt.trades.rules'), p('udt.trades.pair', undefined, 'pair')],
      },
    ],
  },
  challenges: {
    ...base('challenges', 'udt', 4, 4, 'udt.ch.lead'),
    more: [
      {
        id: 'pages',
        title: 'guide.challenges.mPages',
        paras: [p('guide.challenges.p1'), p('guide.challenges.p2'), p('guide.challenges.p3')],
      },
      {
        id: 'rules',
        title: 'guide.challenges.mRules',
        paras: [
          p('guide.challenges.r1'),
          p('guide.challenges.r2'),
          p('guide.challenges.r3'),
          p('guide.challenges.r4', undefined, 'quick'),
        ],
      },
      {
        id: 'mh',
        title: 'guide.challenges.mMh',
        paras: [p('guide.challenges.mh1'), p('guide.challenges.mh2')],
      },
    ],
  },
  academy: {
    ...base('academy', 'udt', 4, 4, 'udt.academy.intro'),
    more: [
      {
        id: 'talents',
        title: 'guide.academy.mTalents',
        paras: [p('udt.scout.intro'), p('udt.scout.note')],
      },
      { id: 'mentors', title: 'udt.academy.mentors', paras: [p('udt.mentor.intro')] },
    ],
  },
  club: base('club', 'udt', 3, 3, 'udt.club.intro'),
  yearbook: {
    ...base('yearbook', 'udt', 3, 3, 'udt.yearbook.intro'),
    more: [
      {
        id: 'nominations',
        title: 'udt.yearbook.nominations',
        paras: [p('udt.yearbook.nominationsText')],
      },
    ],
  },
  // --- Player pages (decision 328)
  overview: {
    ...base('overview', 'play', 4, 4),
    more: [
      { id: 'kinds', title: 'guide.overview.mKinds', paras: [p('guide.overview.mKindsd')] },
      { id: 'series', title: 'guide.overview.mSeries', paras: [p('guide.overview.mSeriesd')] },
    ],
  },
  tournament: {
    ...base('tournament', 'play', 4, 5),
    more: [
      {
        id: 'connect',
        title: 'guide.tournament.mConnect',
        paras: [p('guide.tournament.mConnectd'), p('profile.tokenHint')],
      },
      {
        id: 'bracket',
        title: 'guide.tournament.mBracket',
        paras: [p('guide.tournament.mBracketd'), p('guide.tournament.mBracketPhone')],
      },
      { id: 'match', title: 'guide.tournament.mMatch', paras: [p('guide.tournament.mMatchd')] },
      {
        id: 'bets',
        title: 'bets.howTo',
        paras: [
          p('guide.tournament.mBetsd'),
          p('guide.tournament.mBetsBack'),
          p('guide.tournament.mBetsFloor', undefined, 'floor'),
        ],
      },
      { id: 'watch', title: 'tp.watch', paras: [p('guide.tournament.mWatchd')] },
      {
        id: 'league',
        title: 'guide.tournament.mLeague',
        paras: [p('tp.league.text'), p('tp.ch.text')],
      },
    ],
  },
  match: {
    ...base('match', 'play', 4, 4),
    more: [
      { id: 'mvp', title: 'guide.match.mMvp', paras: [p('match.mvpHint'), p('match.mvpHintMh')] },
      { id: 'outcome', title: 'guide.match.mOutcome', paras: [p('guide.match.mOutcomed')] },
      { id: 'traits', title: 'guide.match.mTraits', paras: [p('trait.log.hint')] },
      { id: 'next', title: 'guide.match.mNext', paras: [p('guide.match.mNextd')] },
    ],
  },
  calendar: {
    ...base('calendar', 'play', 4, 4),
    more: [
      { id: 'planned', title: 'guide.calendar.mPlanned', paras: [p('guide.calendar.mPlannedd')] },
    ],
  },
  stats: {
    ...base('stats', 'play', 4, 5),
    more: [
      { id: 'rating', title: 'rating.title', paras: [p('rating.hint')] },
      { id: 'players', title: 'stats.players', paras: [p('stats.playersHint')] },
      { id: 'records', title: 'stats.records', paras: [p('stats.mapRecordsHint')] },
    ],
  },
  // The Dream Team world of the statistics (decision 423), violet like the Dream Team pages.
  statsDt: {
    ...base('statsDt', 'udt', 4, 4),
    more: [
      { id: 'traits', title: 'stats.dt.tab.traits', paras: [p('stats.dt.traitsHint')] },
      { id: 'teams', title: 'stats.dt.tab.teams', paras: [p('stats.dt.teamsHint')] },
      { id: 'bots', title: 'stats.dt.tab.bots', paras: [p('stats.dt.botsHint')] },
    ],
  },
  shop: {
    ...base('shop', 'play', 4, 4, 'shop.intro'),
    more: [
      {
        id: 'slots',
        title: 'guide.shop.mSlots',
        paras: (['title', 'fanfare', 'dedication'] as const).map((x) =>
          p(`shop.slotHint.${x}`, `shop.slot.${x}`),
        ),
      },
      { id: 'dedication', title: 'guide.shop.mDedication', paras: [p('shop.dedicationHint')] },
    ],
  },
  account: {
    ...base('account', 'play', 4, 4),
    more: [
      {
        id: 'token',
        title: 'guide.account.mToken',
        paras: [p('profile.tokenHint'), p('profile.rotateHint')],
      },
      { id: 'notify', title: 'guide.account.mNotify', paras: [p('profile.notifyDmHint')] },
    ],
  },
  // --- Administration (decision 329)
  admin: {
    ...base('admin', 'admin', 4, 4),
    more: [{ id: 'pages', title: 'guide.admin.mPages', paras: [p('guide.admin.mPagesd')] }],
  },
  form: {
    ...base('form', 'admin', 4, 5),
    more: [
      { id: 'start', title: 'guide.form.mStart', paras: [p('form.autoStartHint')] },
      { id: 'tempo', title: 'guide.form.mTempo', paras: [p('guide.form.mTempod')] },
      { id: 'templates', title: 'guide.form.mTemplates', paras: [p('guide.form.mTemplatesd')] },
      {
        id: 'udt',
        title: 'guide.form.mUdt',
        paras: [p('form.udtHint'), p('form.udtTicketHint'), p('form.udtFinaleHint')],
      },
      { id: 'botai', title: 'guide.form.mBotAi', paras: [p('form.botAiHint')] },
    ],
  },
  series: {
    ...base('series', 'admin', 4, 4),
    more: [
      {
        id: 'auto',
        title: 'guide.series.mAuto',
        paras: [p('series.intro'), p('series.leadHint')],
      },
      { id: 'names', title: 'guide.series.mNames', paras: [p('series.nameHint')] },
    ],
  },
  plan: {
    ...base('plan', 'admin', 4, 4),
    more: [
      { id: 'lengths', title: 'guide.plan.mLengths', paras: [p('guide.plan.lengths')] },
      { id: 'pool', title: 'guide.plan.mPool', paras: [p('guide.plan.pool')] },
      { id: 'windows', title: 'guide.plan.mWindows', paras: [p('guide.plan.windows')] },
    ],
  },
  servers: {
    ...base('servers', 'admin', 4, 4, 'agents.intro'),
    more: [
      { id: 'pool', title: 'guide.servers.mPool', paras: [p('agents.poolHint')] },
      { id: 'address', title: 'guide.servers.mAddress', paras: [p('agents.localAddress')] },
      { id: 'instance', title: 'guide.servers.mInstance', paras: [p('agents.instanceHint')] },
      { id: 'token', title: 'guide.servers.mToken', paras: [p('guide.servers.mTokend')] },
    ],
  },
  bots: {
    ...base('bots', 'admin', 4, 4, 'bots.intro'),
    more: [
      { id: 'lines', title: 'guide.bots.mLines', paras: [p('bots.linesHint')] },
      { id: 'rivals', title: 'guide.bots.mRivals', paras: [p('bots.rivalsHint')] },
      {
        id: 'clans',
        title: 'guide.bots.mClans',
        paras: [p('bots.clanHint'), p('bots.teamNamesHint')],
      },
      { id: 'retire', title: 'guide.bots.mRetire', paras: [p('bots.activeHint')] },
    ],
  },
  settings: {
    ...base('settings', 'admin', 4, 5),
    more: [
      {
        id: 'season',
        title: 'guide.settings.mSeason',
        paras: [p('settings.ratingHint'), p('bets.settingsHint')],
      },
      {
        id: 'challenges',
        title: 'guide.settings.mChallenges',
        paras: [p('guide.settings.ch1'), p('guide.settings.ch2'), p('guide.settings.ch3')],
      },
      { id: 'reset', title: 'guide.settings.mReset', paras: [p('reset.what'), p('reset.keeps')] },
    ],
  },
} satisfies Record<string, GuideDef>;

export type GuideId = keyof typeof GUIDES;

/** Every i18n key a guide uses (for the test). */
export function guideKeys(d: GuideDef): string[] {
  return [
    d.title,
    d.lead,
    ...d.facts,
    ...d.steps.flatMap((s) => [s.title, s.text]),
    ...(d.more ?? []).flatMap((m) => [
      m.title,
      ...m.paras.flatMap((x) => [x.key, ...(x.title ? [x.title] : [])]),
    ]),
  ];
}
