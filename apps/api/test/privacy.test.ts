import fs from 'node:fs';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { afterEach, describe, expect, it } from 'vitest';
import type { RunningApi } from '../src/app.js';
import { renameIn } from '../src/auth/privacy.js';
import { DB, type Db } from '../src/db/database.js';
import { Client, startApi, startSeason, tournamentBody } from './helpers.js';

const dirs: string[] = [];
let api: RunningApi | undefined;
afterEach(async () => {
  await api?.close();
  api = undefined;
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

/** Every string of the database. */
function allText(db: Db): string {
  const out: string[] = [];
  const sql = db.$client;
  const tables = sql.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as {
    name: string;
  }[];
  for (const { name } of tables)
    for (const r of sql.prepare(`SELECT * FROM "${name}"`).all() as Record<string, unknown>[])
      for (const v of Object.values(r)) if (typeof v === 'string') out.push(v);
  return out.join('\n');
}

describe('renameIn', () => {
  it('renames players and teams, never bots', () => {
    const names = new Map([
      ['Mario', 'Deleted-x'],
      ['Mario Team', 'Team X'],
    ]);
    const keys = new Map([['Mario', 'Deleted-x']]);
    const r = renameIn(
      {
        entrants: [
          { kind: 'human', displayName: 'Mario', userId: 'u1' },
          { kind: 'bot', displayName: 'Mario', bot: { name: 'Mario' } },
          { kind: 'team', displayName: 'Mario Team', members: [] },
        ],
        stats: [
          { name: 'Mario', userId: 'u1' },
          { name: 'Mario', bot: true },
        ],
        feed: [{ killer: 'Mario', victim: 'Luna' }],
        scores: { Mario: 3 },
        note: 'Mario',
      },
      names,
      keys,
    );
    expect(r.changed).toBe(true);
    expect(r.value).toEqual({
      entrants: [
        { kind: 'human', displayName: 'Deleted-x', userId: 'u1' },
        { kind: 'bot', displayName: 'Mario', bot: { name: 'Mario' } },
        { kind: 'team', displayName: 'Team X', members: [] },
      ],
      stats: [
        { name: 'Deleted-x', userId: 'u1' },
        { name: 'Mario', bot: true },
      ],
      feed: [{ killer: 'Deleted-x', victim: 'Luna' }],
      scores: { 'Deleted-x': 3 },
      note: 'Mario',
    });
    expect(renameIn({ name: 'Luna' }, names, keys).changed).toBe(false);
  });
});

describe('data protection rights (decisions 376, 377)', () => {
  it('downloads the own data and anonymises an account without breaking the others', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'privacy-'));
    dirs.push(dir);
    ({ api } = await startApi({ TEST_MODE: 'true', DATA_DIR: dir }));
    const admin = await Client.login(api, 'Adminrich', true);
    const mario = await Client.login(api, 'Mariolus');
    const tim = await Client.login(api, 'Timbuktu');
    const marioId = (await mario.get('/me')).body.id as string;
    await admin.post('/agents', { id: 'pi', name: 'Pi' });
    for (const [i, name] of [
      'Xanadu',
      'Loquat',
      'Malcolmo',
      'Brocki',
      'Laurenz',
      'Vissel',
    ].entries())
      await admin.post('/bots', { name, skill: 1 + i });
    await admin.req('PUT', '/settings/udt', { enabled: true });
    await startSeason(admin);
    await mario.post('/udt/team', {
      name: 'Mariolus Marauders',
      tag: 'MM',
      starter: { name: 'Starbot', skill: 3 },
    });
    await tim.post('/udt/team', {
      name: 'Timbuktu Titans',
      tag: 'TT',
      starter: { name: 'Timbot', skill: 3 },
    });
    await admin.post('/udt/test/managers', { count: 2 });
    await admin.post('/udt/test/market-day');
    const cup = (
      await admin.post(
        '/tournaments',
        tournamentBody(
          { name: 'Wintercup', agentId: 'pi', botPool: [], kind: 'udt' },
          { size: 8, format: 'single' },
        ),
      )
    ).body as { id: string };
    for (const c of [mario, tim]) await c.post(`/udt/events/${cup.id}/enter`);
    await admin.post('/udt/test/managers/act');
    const sim = await admin.post(`/udt/test/simulate/${cup.id}`);
    expect(sim.status, JSON.stringify(sim.body)).toBe(200);
    const open = (
      await admin.post(
        '/tournaments',
        tournamentBody(
          {
            name: 'Open',
            agentId: 'pi',
            botPool: ['Luna', 'Bo'].map((name) => ({ name, skill: 3 })),
          },
          { size: 4, format: 'single' },
        ),
      )
    ).body as { id: string };
    for (const c of [mario, tim]) await c.post(`/tournaments/${open.id}/registration`, {});
    expect((await admin.post(`/tournaments/${open.id}/seed`, { mode: 'auto' })).status).toBe(200);
    await mario.post('/feedback/notes', { area: 'league', text: 'Ich bin Mariolus aus Koeln' });
    // A live map track with the player in it.
    const trackDir = path.join(dir, 'spectate', 'tracks', open.id);
    fs.mkdirSync(trackDir, { recursive: true });
    const track = path.join(trackDir, 'W1-1-1.json.gz');
    fs.writeFileSync(
      track,
      zlib.gzipSync(JSON.stringify({ players: [{ name: 'Mariolus', userId: marioId }] })),
    );

    // Art. 15/20: the download.
    const res = await fetch(`${api.url}/api/me/data`, { headers: { Cookie: mario.cookie } });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-disposition')).toMatch(/^attachment; filename="my-data-/);
    const raw = await res.text();
    const data = JSON.parse(raw);
    expect(data.account).toMatchObject({ id: marioId, displayName: 'Mariolus' });
    expect(data.sessions.length).toBeGreaterThan(0);
    expect(Object.keys(data.tables)).toEqual(
      expect.arrayContaining([
        'udt_teams',
        'udt_roster',
        'neuro_ledger',
        'registrations',
        'feedback',
      ]),
    );
    expect(data.tables.udt_teams[0].name).toBe('Mariolus Marauders');
    expect(data.playedIn.map((t: { id: string }) => t.id)).toEqual(
      expect.arrayContaining([cup.id, open.id]),
    );
    const joinToken = (await mario.get('/me')).body.joinToken as string;
    expect(raw).not.toContain(joinToken);
    expect(raw).not.toContain('Timbuktu Titans');
    expect((await new Client(api).get('/me/data')).status).toBe(401);

    // Art. 17: only admins, not the own account, not during a running tournament.
    expect((await tim.post(`/users/${marioId}/erase`)).status).toBe(403);
    const adminId = (await admin.get('/me')).body.id as string;
    expect((await admin.post(`/users/${adminId}/erase`)).status).toBe(403);
    const db = api.app.get<Db>(DB);
    db.$client.prepare("UPDATE tournaments SET phase = 'running' WHERE id = ?").run(open.id);
    expect((await admin.post(`/users/${marioId}/erase`)).body.key).toBe(
      'the player plays in a running tournament',
    );
    db.$client.prepare("UPDATE tournaments SET phase = 'seeded' WHERE id = ?").run(open.id);

    expect(JSON.stringify((await admin.get(`/tournaments/${cup.id}`)).body)).toContain('Mariolus');
    const statsBefore = (await admin.get('/stats/players?season=lifetime')).body;
    const done = await admin.post(`/users/${marioId}/erase`);
    expect(done.status, JSON.stringify(done.body)).toBe(200);
    const neutral = done.body.displayName as string;
    expect(neutral).toMatch(/^Deleted-[A-Za-z0-9]{6}$/);
    expect(done.body.files).toBe(1);

    const text = allText(db);
    for (const s of ['Mariolus', 'mariolus', 'Marauders', 'Koeln', 'dev:mariolus', joinToken])
      expect(text, s).not.toContain(s);
    expect(text).toContain('Timbuktu Titans');
    expect(zlib.gunzipSync(fs.readFileSync(track)).toString()).toContain(neutral);
    // Logged out everywhere; the old Discord login would make a new account.
    expect((await mario.get('/me')).status).toBe(401);
    // The others are untouched, every page still loads with the neutral name.
    const pageAfter = (await admin.get(`/tournaments/${cup.id}`)).body;
    expect(JSON.stringify(pageAfter)).not.toContain('Mariolus');
    expect((await admin.get(`/tournaments/${open.id}`)).status).toBe(200);
    expect(JSON.stringify((await admin.get(`/tournaments/${open.id}`)).body)).toContain(neutral);
    expect((await tim.get('/me')).body.displayName).toBe('Timbuktu');
    expect((await admin.get('/stats/players?season=lifetime')).body).toEqual(statsBefore);
    const log = db.$client
      .prepare("SELECT by_user, target_user FROM moderation_log WHERE action = 'erase'")
      .all();
    expect(log).toEqual([{ by_user: adminId, target_user: marioId }]);
    expect((await admin.post(`/users/${marioId}/erase`)).status).toBe(409);
  });
});
