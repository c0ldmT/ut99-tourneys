#!/usr/bin/env node
/* global console, fetch, document, localStorage */
// Screenshots of every page for UI reviews (before/after a change), with demo data.
//
//   1. Build the web app (pnpm -r --filter "./packages/*" build; cd apps/web && npx ng build).
//   2. Start the API with test mode and dev login on an empty data folder, e.g.
//        cd apps/api && PORT=8099 DATA_DIR=/tmp/ui-data DEV_LOGIN=true TEST_MODE=true \
//          WEB_DIST=$PWD/../web/dist PUBLIC_URL=http://localhost:8099 \
//          node --conditions=@tourney/source --import tsx src/main.ts
//   3. node scripts/ui-snapshots.mjs seed                 (once per data folder)
//      node scripts/ui-snapshots.mjs shoot <out-folder>   (needs Playwright: require('playwright'))
//
// Options of "shoot": --widths 1280,390  --lang de|en  --only name,name  --base http://localhost:8099
// Writes <name>-<width>.png and report.json (page height, horizontal overflow, page errors).
import { parseArgs } from 'node:util';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    base: { type: 'string', default: 'http://localhost:8099' },
    widths: { type: 'string', default: '1280,390' },
    lang: { type: 'string', default: 'de' },
    only: { type: 'string' },
  },
});
const BASE = values.base;
const [command, outDir] = positionals;

class Client {
  cookie = '';
  async req(method, url, body) {
    const res = await fetch(`${BASE}/api${url}`, {
      method,
      headers: {
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(method !== 'GET' ? { 'x-tourney': '1' } : {}),
        ...(this.cookie ? { Cookie: this.cookie } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    for (const c of res.headers.getSetCookie()) {
      const [pair] = c.split(';');
      if (pair.startsWith('tsid=')) this.cookie = pair;
    }
    const text = await res.text();
    let parsed = text;
    try {
      parsed = text ? JSON.parse(text) : undefined;
    } catch {
      // not JSON
    }
    if (res.status >= 400) console.log(`  ${method} ${url} -> ${res.status} ${text.slice(0, 160)}`);
    return parsed;
  }
  get(url) {
    return this.req('GET', url);
  }
  post(url, body = {}) {
    return this.req('POST', url, body);
  }
  put(url, body) {
    return this.req('PUT', url, body);
  }
  static async login(name, admin = false) {
    const c = new Client();
    await c.post('/auth/dev-login', { name, admin });
    if (!c.cookie) throw new Error(`dev login failed for ${name} (DEV_LOGIN=true?)`);
    return c;
  }
}

const RULES = {
  mapPool: ['DM-Deck16][', 'DM-Morpheus', 'DM-Phobos', 'DM-Codex'],
  voteTimeoutSec: 15,
};
const BOTS = [
  'Xan',
  'Loque',
  'Malcolm',
  'Brock',
  'Lauren',
  'Visse',
  'Tamika',
  'Dominator',
  'Rankin',
];
const tournament = (over, settings) => ({
  name: 'Cup',
  agentId: 'pi',
  profileId: 'local',
  botPool: BOTS.map((name, i) => ({ name, skill: 7 - (i % 7) })),
  settings: {
    format: 'double',
    size: 8,
    checkInWindowMin: 1,
    noShowSec: 60,
    reconnectGraceSec: 60,
    postTournamentShutdownSec: 30,
    ...settings,
    game: { adapter: 'ut99-dm', rules: RULES },
  },
  ...over,
});

/** Demo data: a season, Dream Team with test and AI managers, four simulated cups, four league evenings. */
async function seed() {
  const admin = await Client.login('Mario', true);
  const players = {};
  for (const n of ['Anna', 'Tim', 'Lena', 'Kai', 'Jonas']) players[n] = await Client.login(n);
  await admin.post('/agents', { id: 'pi', name: 'Main server' });
  await admin.post('/agents', { id: 'vps2', name: 'Server 2' });
  const names = [...BOTS, 'Raven', 'Cryss', 'Kragoth', 'Barktooth', 'Othello', 'Grail', 'Arkon'];
  for (let i = 0; i < names.length; i++)
    await admin.post('/bots', { name: names[i], skill: 1 + (i % 7) });
  await admin.put('/settings/udt', { enabled: true });
  const { today } = await admin.get('/seasons');
  const [y, m, d] = today.split('-').map(Number);
  const end = new Date(Date.UTC(y, m - 1, d + 30)).toISOString().slice(0, 10);
  await admin.post('/seasons', { startDate: today, endDate: end });
  await admin.post('/udt/test/managers', { count: 8 });
  // Two AI managers: the league shows all its marks (manager, AI manager, placeholder).
  await admin.put('/settings/udt', { aiEnabled: true, aiCount: 2 });
  await admin.post('/udt/ai/ensure');
  await admin.post('/udt/test/market-day');
  const teams = [
    [admin, 'Nexus Gaming', 'NX', 'Nova'],
    [players.Anna, 'Iron Guard', 'IG', 'Blitz'],
    [players.Tim, 'Aces High', 'AC', 'Vex'],
    [players.Lena, 'Frag Factory', 'FF', 'Pyro'],
  ];
  for (const [c, name, tag, starter] of teams)
    await c.post('/udt/team', { name, tag, starter: { name: starter, skill: 3 } });
  await admin.put('/settings/udt', {
    league: {
      enabled: true,
      tiers: 2,
      size: 8,
      slotDays: [0, 1, 2, 3, 4, 5, 6],
      agentId: 'pi',
      profileId: 'local',
      mapPool: ['DM-Deck16][', 'DM-Morpheus'],
    },
  });
  const open = await admin.post('/tournaments', tournament({ name: 'Friday Night Cup' }, {}));
  for (const n of ['Anna', 'Tim', 'Kai', 'Jonas'])
    await players[n].post(`/tournaments/${open.id}/registration`);
  await admin.post(
    '/tournaments',
    tournament({ name: 'Monster Hunt Night' }, { size: 4, format: 'single' }),
  );
  // Drawn, not started: the bracket, "for you" and open bets.
  const drawn = await admin.post(
    '/tournaments',
    tournament({ name: 'Thursday Sprint' }, { format: 'single' }),
  );
  await admin.post(`/tournaments/${drawn.id}/registration`);
  for (const n of ['Anna', 'Tim', 'Kai'])
    await players[n].post(`/tournaments/${drawn.id}/registration`);
  await admin.post(`/tournaments/${drawn.id}/seed`, { mode: 'auto' });
  // A team tournament in its sign-up: a team of two, one player without a team.
  const clash = await admin.post(
    '/tournaments',
    tournament({ name: '2v2 Team Clash' }, { size: 4, format: 'single', teamSize: 2 }),
  );
  const mine = await admin.post(`/tournaments/${clash.id}/teams`, {
    name: 'Night Shift',
    tag: 'NS',
  });
  const code = mine.teams?.find((x) => x.inviteCode)?.inviteCode;
  if (code) await players.Anna.post(`/tournaments/${clash.id}/teams/join`, { code });
  await players.Tim.post(`/tournaments/${clash.id}/registration`);
  for (let i = 1; i <= 4; i++) {
    const cup = await admin.post(
      '/tournaments',
      tournament({ name: `Dream Team Cup #${i}`, botPool: [], kind: 'udt' }, { format: 'single' }),
    );
    for (const [c] of teams) await c.post(`/udt/events/${cup.id}/enter`);
    await admin.post('/udt/test/managers/act');
    await admin.post(`/udt/test/simulate/${cup.id}`);
    await admin.post('/udt/test/advance', { hours: 24 });
  }
  await admin.post('/udt/test/signatures');
  await admin.post('/udt/test/advance', { hours: 48 });
  for (let i = 0; i < 4; i++) await admin.post('/udt/test/league/day');
  const offers = (await admin.get('/udt/market')).offers ?? [];
  for (const o of [...offers].sort((a, b) => a.price - b.price).slice(0, 1))
    await admin.post('/udt/market/buy', { botId: o.botId });
  await admin.post(
    '/tournaments',
    tournament({ name: 'Dream Team Cup #5', botPool: [], kind: 'udt' }, { format: 'single' }),
  );
  await seedChallenges(admin, players);
  await seedTeam(admin);
  console.log('seeded');
}

/**
 * A full team for the first manager (decision 441): seven bots (bought, scouted, built from a
 * blueprint) at different levels with zero to three traits, one of them tired, trait cards in
 * the inventory - so the bot cards, the lineup and the to-do list show every state.
 */
async function seedTeam(admin) {
  await admin.post('/udt/test/neuro', { amount: 90000 });
  const market = await admin.get('/udt/market');
  for (const o of [...(market.offers ?? [])].sort((a, b) => a.price - b.price).slice(0, 2))
    await admin.post('/udt/market/buy', { botId: o.botId });
  await admin.post('/udt/packs/open', { box: 'premium', ten: true });
  for (const [pick, name] of [
    [0, 'Echo'],
    [1, 'Ghost'],
  ]) {
    await admin.post('/udt/academy/scout');
    await admin.post('/udt/academy/sign', { pick, name });
  }
  let packs = await admin.get('/udt/packs');
  const blueprint = packs.blueprints?.[0];
  if (blueprint)
    await admin.post('/udt/academy/build', {
      blueprintId: blueprint.id,
      name: 'Rookie-X',
      traits: { accuracy: 0.2, alertness: 0, strafing: -0.1 },
    });
  let { roster } = await admin.get('/udt');
  // Levels open trait slots (1, 3 from level 5, 5 from level 10); one bot is tired.
  const levels = [5, 10, 6, 3, 5, 2, 1];
  const stamina = [100, 34, 58, 72, 91, 100, 100];
  for (const [i, b] of roster.entries())
    await admin.post(`/udt/test/roster/${b.botId}`, { level: levels[i], stamina: stamina[i] });
  ({ roster } = await admin.get('/udt'));
  const want = [3, 2, 1, 0, 2, 0, 0];
  const cards = [...(packs.inventory ?? [])];
  for (const [i, b] of roster.entries())
    for (let k = b.udtTraits.length; k < Math.min(want[i] ?? 0, b.slots) && cards.length; k++) {
      const c = cards.shift();
      await admin.post(`/udt/traits/${c.id}/assign`, {
        botId: b.botId,
        ...(c.needsWeapon ? { weapon: 'Botpack.ShockRifle' } : {}),
      });
    }
  const ids = roster.map((b) => b.botId);
  await admin.put('/udt/lineup', {
    dm: ids.slice(0, 5),
    mh: [ids[1], ids[0], ids[4], ids[3], ids[2]].filter(Boolean),
    bench: ids.slice(5, 6),
  });
}

/**
 * Challenges in every state (decision 440): an evening with two played ones, then on the next
 * day one booked for the evening, one waiting for the admin's answer, one sent, one open.
 */
async function seedChallenges(admin, players) {
  await admin.post('/udt/test/challenges/tick'); // the servers get a test profile
  await admin.put('/settings/udt', { challenge: { enabled: true } });
  const id = async (c) => (await c.get('/me')).id;
  const ids = { Anna: await id(players.Anna), Tim: await id(players.Tim), Mario: await id(admin) };
  ids.Lena = await id(players.Lena);
  /** The free starts of the day `day` days ahead, for a 1v1 against `to`. */
  const starts = async (c, day, to) => {
    const q = `mode=dm&bestOf=1${to ? `&opponent=${to}` : ''}`;
    const s = await c.get(`/udt/challenges/slots?${q}`);
    return (s.days?.[day]?.starts ?? []).filter((x) => x.state === 'free').map((x) => x.at);
  };
  const send = async (c, to, at, over = {}) => {
    const body = { to, mode: 'dm', teamSize: 1, bestOf: 1, map: null, stake: 100, at, ...over };
    return (await c.post('/udt/challenges', body)).id;
  };
  const to = async (iso) => {
    const now = Date.parse((await admin.get('/udt/test')).now);
    const hours = Math.ceil((Date.parse(iso) - now) / 3_600_000);
    if (hours > 0) await admin.post('/udt/test/advance', { hours });
    await admin.post('/udt/test/challenges/tick');
  };
  const play = async () => {
    const eve = await admin.get('/udt/challenges/evenings');
    for (const c of (eve.days ?? []).flatMap((d) => d.items))
      if (c.status === 'locked' && c.tournamentId)
        await admin.post(`/udt/test/simulate/${c.tournamentId}`);
    await admin.post('/udt/test/challenges/tick');
  };
  // Tomorrow evening: two games, played.
  const first = await starts(admin, 1, ids.Anna);
  if (first.length < 2) return console.log('  no challenge starts - skipped');
  const a = await send(admin, ids.Anna, first[0], { stake: 200, message: 'Rematch of the cup?' });
  await players.Anna.post(`/udt/challenges/${a}/accept`);
  const b = await send(players.Tim, ids.Lena, first[1]);
  await players.Lena.post(`/udt/challenges/${b}/accept`);
  await to(new Date(Date.parse(first[1]) - 60 * 60_000).toISOString());
  await play();
  // The day after: booked, waiting, sent, open.
  await to(new Date(Date.parse(first[1]) + 17 * 3_600_000).toISOString());
  const next = await starts(admin, 0, ids.Tim);
  const later = await starts(admin, 1, ids.Anna);
  if (next.length < 4 || later.length < 3) return console.log('  no later starts - skipped');
  // a best of three needs room before the window ends
  const c = await send(players.Tim, ids.Mario, next.at(-4), { bestOf: 3, stake: 150 });
  await admin.post(`/udt/challenges/${c}/accept`);
  const d = await send(players.Lena, ids.Anna, next.at(-2));
  await players.Anna.post(`/udt/challenges/${d}/accept`);
  await send(players.Anna, ids.Mario, later[0], { stake: 150, message: 'Double or nothing' });
  await send(admin, ids.Lena, later[1], { stake: 0 });
  await send(players.Tim, null, later[2], { open: 'all', stake: 100 });
}

async function routes(admin) {
  const list = await admin.get('/tournaments');
  const udt = await admin.get('/udt');
  const league = list.find((t) => t.format === 'fixtures');
  const cup = list.find((t) => t.kind === 'udt' && t.phase === 'finished');
  const open = list.find((t) => t.phase === 'draft' && t.kind !== 'udt' && t.teamSize === 1);
  const drawn = list.find((t) => t.phase === 'seeded' && t.kind !== 'udt');
  const team = list.find((t) => t.phase === 'draft' && t.kind !== 'udt' && t.teamSize > 1);
  const bot = udt?.roster?.[0]?.botId;
  return [
    ['home', '/'],
    ['calendar', '/calendar'],
    ['stats', '/stats/t/ratings'],
    ['stats-players', '/stats/t/players'],
    ['stats-dt', '/stats/dt/overview'],
    ['stats-dt-bots', '/stats/dt/bots'],
    ['stats-dt-traits', '/stats/dt/traits'],
    ['stats-bets', '/stats/bets'],
    ['shop', '/shop'],
    ['profile', '/profile'],
    ['udt-hub', '/udt'],
    ['udt-team', '/udt/team'],
    ...(bot ? [['udt-bot', `/udt/bot/${bot}`]] : []),
    ['udt-league', '/udt/league'],
    ['udt-league-games', '/udt/league/games'],
    ['udt-league-final', '/udt/league/final'],
    ['udt-market', '/udt/market'],
    ['udt-packs', '/udt/packs'],
    ['udt-trades', '/udt/trades'],
    ['udt-challenges', '/udt/challenges'],
    ['udt-ch-evenings', '/udt/challenges/evenings'],
    ['udt-ch-record', '/udt/challenges/record'],
    ['udt-club', '/udt/club'],
    ['udt-academy', '/udt/academy'],
    ['udt-academy-own', '/udt/academy#own'],
    ['udt-finance', '/udt/finance'],
    ['udt-yearbook', '/udt/yearbook'],
    ['udt-events', '/udt/events'],
    ['udt-squads', '/udt/squads'],
    ...(udt.team ? [['udt-squad', `/udt/squads/${udt.team.userId}`]] : []),
    ['udt-table', '/udt/table'],
    ...(open ? [['t-open', `/t/${open.id}`]] : []),
    ...(drawn ? [['t-drawn', `/t/${drawn.id}`]] : []),
    ...(team ? [['t-team', `/t/${team.id}`]] : []),
    ...(cup ? [['t-cup', `/t/${cup.id}`]] : []),
    ...(league ? [['t-league', `/t/${league.id}`]] : []),
    ['new', '/new'],
    ['admin', '/admin'],
    ['agents', '/admin/agents'],
    ['bots', '/admin/bots'],
    ['settings', '/admin/settings'],
    ...['bets', 'bots', 'udt', 'league', 'challenge', 'system'].map((t) => [
      `settings-${t}`,
      `/admin/settings?tab=${t}`,
    ]),
    ['series', '/admin/series'],
    ['moderation', '/moderation'],
    ['users', '/admin/users'],
  ];
}

async function shoot(out) {
  if (!out) throw new Error('usage: ui-snapshots.mjs shoot <out-folder>');
  let playwright;
  try {
    // require() honours NODE_PATH, so a global Playwright works too.
    playwright = createRequire(import.meta.url)('playwright');
  } catch {
    throw new Error('Playwright is missing (npm i -g playwright, then NODE_PATH=$(npm root -g))');
  }
  const admin = await Client.login('Mario', true);
  // The "what's new" dialog would cover every page: mark all notes as read.
  const notes = await admin.get('/patch-notes');
  if (notes?.latest) await admin.post('/me/patch-notes/seen', { id: notes.latest });
  const only = values.only?.split(',');
  const pages = (await routes(admin)).filter(([name]) => !only || only.includes(name));
  const tsid = admin.cookie.split('=')[1];
  fs.mkdirSync(out, { recursive: true });
  const browser = await playwright.chromium.launch();
  const report = [];
  for (const width of values.widths.split(',').map(Number)) {
    const ctx = await browser.newContext({ viewport: { width, height: 900 } });
    await ctx.addCookies([{ name: 'tsid', value: tsid, url: BASE }]);
    await ctx.addInitScript((lang) => {
      localStorage.setItem('tourney.lang', lang);
    }, values.lang);
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    for (const [name, url] of pages) {
      await page.goto(BASE + url, { waitUntil: 'networkidle' }).catch(() => {});
      await page.waitForTimeout(800);
      const sw = await page.evaluate(() => document.documentElement.scrollWidth);
      await page.screenshot({ path: path.join(out, `${name}-${width}.png`), fullPage: true });
      report.push({ name, width, overflow: sw > width, scrollWidth: sw, errors: errors.splice(0) });
    }
    await ctx.close();
  }
  await browser.close();
  fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 1));
  const bad = report.filter((r) => r.overflow || r.errors.length);
  for (const r of bad)
    console.log(`${r.name}-${r.width}: overflow ${r.overflow}, errors ${r.errors.join(' | ')}`);
  console.log(`${report.length} screenshots in ${out}, ${bad.length} with problems`);
}

if (command === 'seed') await seed();
else if (command === 'shoot') await shoot(outDir);
else
  console.log('usage: ui-snapshots.mjs seed | shoot <out-folder> [--widths 1280,390] [--lang de]');
