/**
 * Data protection rights (decisions 376, 377): a player downloads everything stored about them
 * (Art. 15 and 20 GDPR), an admin anonymises an account on request (Art. 17).
 *
 * Both work on the database as it is, table by table: a new table with a user column is in the
 * download without a change here. The anonymisation keeps results, tables and statistics of the
 * others correct - the account stays with its id, but without anything that points to the person.
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { Controller, Get, HttpCode, Inject, Injectable, Param, Post, Res } from '@nestjs/common';
import type { Response } from 'express';
import { CLOCK, CONFIG, type ApiClock, type ApiConfig } from '../config.js';
import { DB, type Db } from '../db/database.js';
import { conflict, forbidden, notFound } from '../common/http.js';
import { newJoinToken, randomId } from '../common/ids.js';
import { LOGGER, type ApiLogger } from '../common/logger.js';
import { EventLogService } from '../tournaments/event-log.service.js';
import { StatsService } from '../stats/stats.service.js';
import { userKey } from '../stats/facts.js';
import { AdminOnly, CurrentUser } from './guard.js';
import type { User } from './users.service.js';

/** Columns that hold the id of the user a row belongs to (or who did something). */
const USER_COLUMNS = [
  'user_id',
  'from_user',
  'to_user',
  'by_user',
  'target_user',
  'created_by',
  'udt_owner',
  'made_by',
  'winner_user',
  'decided_by',
];
/** Secrets never go into a download (also not inside JSON). */
const SECRET = /token|secret|webhook|password|id_hash/i;
/** Tables that are the account itself (own part of the download) or nothing personal. */
const NOT_LISTED = new Set(['users', 'sessions']);
/** Rows a user made as an admin: only what identifies them. */
const SUMMARY: Record<string, string[]> = {
  tournaments: ['id', 'name', 'kind', 'phase', 'created_at'],
  series: ['id', 'name', 'created_at'],
  tournament_presets: ['id', 'name', 'created_at'],
};
/** JSON keys whose strings are names of players or teams. */
const NAME_KEYS = new Set([
  'displayName',
  'name',
  'gameName',
  'teamName',
  'killer',
  'victim',
  'target',
]);

type Row = Record<string, unknown>;

const parse = (s: string): unknown => {
  try {
    return JSON.parse(s) as unknown;
  } catch {
    return s;
  }
};

/** Removes secret keys at any depth. */
function withoutSecrets(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(withoutSecrets);
  if (v && typeof v === 'object') {
    const out: Row = {};
    for (const [k, x] of Object.entries(v)) if (!SECRET.test(k)) out[k] = withoutSecrets(x);
    return out;
  }
  return v;
}

/**
 * Replaces the given names in a parsed JSON value: strings under a name key and, for the player,
 * keys that are exactly the name. Inside a bot only the names in `inBots` (team names: a Dream
 * Team entrant is a bot named like the team), never the player's - a library bot may share it.
 */
export function renameIn(
  v: unknown,
  names: Map<string, string>,
  keyNames: Map<string, string>,
  inBots: ReadonlySet<string> = new Set(),
) {
  let changed = false;
  const walk = (x: unknown, key: string | null, bot: boolean): unknown => {
    if (typeof x === 'string') {
      const to =
        key !== null && NAME_KEYS.has(key) && (!bot || inBots.has(x)) ? names.get(x) : undefined;
      if (to === undefined) return x;
      changed = true;
      return to;
    }
    if (Array.isArray(x)) return x.map((e) => walk(e, key, bot));
    if (x && typeof x === 'object') {
      const o = x as Row;
      const isBot = bot || o.bot === true || o.kind === 'bot';
      const out: Row = {};
      for (const [k, e] of Object.entries(o)) {
        const k2 = keyNames.get(k) ?? k;
        if (k2 !== k) changed = true;
        out[k2] = walk(e, k, isBot);
      }
      return out;
    }
    return x;
  };
  const out = walk(v, null, false);
  return { value: out, changed };
}

@Injectable()
export class PrivacyService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CONFIG) private readonly config: ApiConfig,
    @Inject(CLOCK) private readonly clock: ApiClock,
    @Inject(LOGGER) private readonly log: ApiLogger,
    @Inject(EventLogService) private readonly events: EventLogService,
    @Inject(StatsService) private readonly stats: StatsService,
  ) {}

  private get sql() {
    return this.db.$client;
  }

  private tables(): { name: string; columns: { name: string; type: string }[] }[] {
    const names = this.sql
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")
      .all() as { name: string }[];
    return names.map(({ name }) => ({
      name,
      columns: this.sql.prepare(`PRAGMA table_info("${name}")`).all() as {
        name: string;
        type: string;
      }[],
    }));
  }

  /** Everything stored about the user (decision 376). */
  exportData(user: User) {
    const uid = user.id;
    const tables: Record<string, Row[]> = {};
    for (const t of this.tables()) {
      if (NOT_LISTED.has(t.name)) continue;
      const by = t.columns.filter((c) => USER_COLUMNS.includes(c.name)).map((c) => c.name);
      if (!by.length) continue;
      const keep = SUMMARY[t.name];
      const cols = t.columns
        .filter((c) => !SECRET.test(c.name) && !/BLOB/i.test(c.type))
        .filter((c) => !keep || keep.includes(c.name))
        .map((c) => `"${c.name}"`);
      const where = by.map((c) => `"${c}" = ?`).join(' OR ');
      const rows = this.sql
        .prepare(`SELECT ${cols.join(', ')} FROM "${t.name}" WHERE ${where}`)
        .all(...by.map(() => uid)) as Row[];
      if (!rows.length) continue;
      tables[t.name] = rows.map((r) => {
        const out: Row = {};
        for (const [k, v] of Object.entries(r))
          out[k] = withoutSecrets(typeof v === 'string' && k.endsWith('_json') ? parse(v) : v);
        return out;
      });
    }
    const sessions = this.sql
      .prepare('SELECT created_at, expires_at FROM sessions WHERE user_id = ?')
      .all(uid);
    const playedIn = this.sql
      .prepare(
        `SELECT t.id, t.name, t.created_at FROM tournaments t
         WHERE t.id IN (SELECT DISTINCT tournament_id FROM events WHERE instr(json, ?) > 0)
         ORDER BY t.created_at`,
      )
      .all(uid);
    const account = withoutSecrets({
      id: user.id,
      discordId: user.discordId,
      discordUserName: user.username,
      displayName: user.displayName,
      avatar: user.avatar,
      isAdmin: user.isAdmin,
      isModerator: user.isModerator,
      createdAt: user.createdAt,
      lastLoginAt: user.lastLoginAt,
      lastSeenAt: user.lastSeenAt,
      notifyDm: user.notifyDm,
      look: user.lookJson ? parse(user.lookJson) : null,
      warnings: user.warnings,
      textBanUntil: user.textBanUntil,
      bannedUntil: user.bannedUntil,
    });
    return {
      site: this.config.siteName,
      generatedAt: new Date(this.clock.now()).toISOString(),
      about: {
        en: 'Everything this website stores about your account: the account, your sessions (without the keys), the tournaments you played in, your lifetime statistics and every row of the database that belongs to you, by table. Your personal join token is left out (it is a password; you see it on your account page). Not in here: the IP addresses a game server remembers for rejoining, server logs (at most 30 days) and backups (14 days).',
        de: 'Alles, was diese Website zu deinem Konto speichert: das Konto, deine Anmeldungen (ohne Schlüssel), die Turniere, in denen du gespielt hast, deine Statistik über alle Seasons und jede Zeile der Datenbank, die zu dir gehört, nach Tabellen. Dein persönlicher Beitritts-Token fehlt (er ist ein Passwort; du siehst ihn auf deiner Konto-Seite). Nicht enthalten: die IP-Adressen, die sich ein Spielserver für den Wiedereinstieg merkt, Server-Protokolle (höchstens 30 Tage) und Sicherungen (14 Tage).',
      },
      account,
      sessions,
      playedIn,
      statistics: this.stats.player(userKey(uid), 'lifetime') ?? null,
      tables,
    };
  }

  /** A neutral player name nobody has. */
  private neutralName(): string {
    const taken = this.sql.prepare('SELECT 1 FROM users WHERE display_key = ?');
    for (;;) {
      const name = `Deleted-${randomId(6)}`;
      if (!taken.get(name.toLowerCase())) return name;
    }
  }

  /** A neutral team name and tag that are free in the season. */
  private neutralTeam(season: number): { name: string; tag: string } {
    const taken = this.sql.prepare(
      'SELECT 1 FROM udt_teams WHERE season = ? AND (name_key = ? OR tag_key = ?)',
    );
    for (;;) {
      const code = randomId(4).toUpperCase();
      const name = `Team ${code}`;
      const tag = `[${code.slice(0, 3)}]`;
      if (!taken.get(season, name.toLowerCase(), tag.toLowerCase())) return { name, tag };
    }
  }

  /**
   * Anonymises an account (decision 377): Discord details, avatar, join token, settings, roles,
   * sessions, notices, feedback, the player's moderation texts and messages go; the player name
   * and the Dream Team team names become neutral everywhere they were copied (tournament logs,
   * statistics, replays, live map tracks). Ids, results and Neuro stay, so brackets, tables and
   * the statistics of the others stay correct. Not while the player plays in a running tournament.
   */
  erase(admin: User, userId: string): { displayName: string; rows: number; files: number } {
    const u = this.sql
      .prepare('SELECT id, discord_id, display_name, username FROM users WHERE id = ?')
      .get(userId) as
      { id: string; discord_id: string; display_name: string; username: string } | undefined;
    if (!u) throw notFound('user');
    if (u.id === admin.id) throw forbidden('you cannot anonymise your own account');
    if (u.discord_id.startsWith('ai:')) throw forbidden('AI managers have no personal data');
    if (u.discord_id.startsWith('deleted:')) throw conflict('the account is already anonymised');
    const busy = this.sql
      .prepare(
        `SELECT 1 FROM tournaments t WHERE t.phase IN ('running', 'paused') AND (
           EXISTS (SELECT 1 FROM registrations r WHERE r.tournament_id = t.id AND r.user_id = ?)
           OR EXISTS (SELECT 1 FROM udt_entries e WHERE e.tournament_id = t.id AND e.user_id = ?)
           OR EXISTS (SELECT 1 FROM events v WHERE v.tournament_id = t.id AND instr(v.json, ?) > 0))
         LIMIT 1`,
      )
      .get(userId, userId, userId);
    if (busy) throw conflict('the player plays in a running tournament');

    const neutral = this.neutralName();
    const names = new Map<string, string>([[u.display_name, neutral]]);
    const keyNames = new Map<string, string>([[u.display_name, neutral]]);
    const teamNames = new Set<string>();
    const teams = this.sql
      .prepare('SELECT season, name FROM udt_teams WHERE user_id = ?')
      .all(userId) as { season: number; name: string }[];
    const newTeams = teams.map((t) => ({ ...t, ...this.neutralTeam(t.season) }));
    // A team name another manager also had (in another season) stays: it could be theirs.
    const shared = this.sql.prepare('SELECT 1 FROM udt_teams WHERE name_key = ? AND user_id <> ?');
    for (const t of newTeams) {
      const old = teams.find((x) => x.season === t.season)!.name;
      if (!names.has(old) && !shared.get(old.toLowerCase(), userId)) {
        names.set(old, t.name);
        teamNames.add(old);
      }
    }
    const now = new Date(this.clock.now()).toISOString();
    const touched = new Set<string>();
    let rows = 0;

    this.sql.transaction(() => {
      this.sql
        .prepare(
          `UPDATE users SET discord_id = ?, username = ?, display_name = ?, display_key = ?,
             avatar = NULL, join_token = ?, notify_dm = 0, look_json = NULL, is_admin = 0,
             is_moderator = 0, warnings = 0, text_ban_until = NULL, banned_until = NULL,
             last_seen_at = NULL
           WHERE id = ?`,
        )
        .run(
          `deleted:${userId}`,
          neutral.toLowerCase(),
          neutral,
          neutral.toLowerCase(),
          newJoinToken(),
          userId,
        );
      for (const sql of [
        'DELETE FROM sessions WHERE user_id = ?',
        'DELETE FROM user_notices WHERE user_id = ?',
        'DELETE FROM feedback WHERE user_id = ?',
        'DELETE FROM moderation_reports WHERE user_id = ?',
        'DELETE FROM tournament_presets WHERE user_id = ?',
        "DELETE FROM moderation_items WHERE user_id = ? OR (kind = 'name' AND ref = ?)",
        'UPDATE moderation_log SET detail_json = NULL WHERE target_user = ?',
        'UPDATE udt_trades SET message = NULL WHERE from_user = ?',
        'UPDATE udt_challenges SET message = NULL WHERE from_user = ?',
      ])
        this.sql.prepare(sql).run(...(sql.includes('ref = ?') ? [userId, userId] : [userId]));
      for (const t of newTeams) {
        this.sql
          .prepare(
            'UPDATE udt_teams SET name = ?, name_key = ?, tag = ?, tag_key = ? WHERE season = ? AND user_id = ?',
          )
          .run(t.name, t.name.toLowerCase(), t.tag, t.tag.toLowerCase(), t.season, userId);
      }
      const latest = newTeams.sort((a, b) => b.season - a.season)[0];
      if (latest)
        this.sql
          .prepare('UPDATE league_clubs SET name = ?, tag = ? WHERE user_id = ?')
          .run(latest.name, latest.tag, userId);

      // Copies of the names in JSON columns (tournament logs, entrants, lineups, statistics ...).
      for (const t of this.tables()) {
        if (t.name === 'users') continue;
        for (const c of t.columns) {
          if (!/TEXT/i.test(c.type) && c.type !== '') continue;
          for (const old of names.keys()) {
            const hits = this.sql
              .prepare(
                `SELECT rowid AS rid, "${c.name}" AS v FROM "${t.name}" WHERE instr("${c.name}", ?) > 0`,
              )
              .all(JSON.stringify(old)) as { rid: number; v: string }[];
            for (const h of hits) {
              const parsed = parse(h.v);
              if (typeof parsed !== 'object' || parsed === null) continue;
              const r = renameIn(parsed, names, keyNames, teamNames);
              if (!r.changed) continue;
              this.sql
                .prepare(`UPDATE "${t.name}" SET "${c.name}" = ? WHERE rowid = ?`)
                .run(JSON.stringify(r.value), h.rid);
              rows++;
              if (t.name === 'events') {
                const tid = this.sql
                  .prepare('SELECT tournament_id AS t FROM events WHERE rowid = ?')
                  .get(h.rid) as { t: string };
                touched.add(tid.t);
              }
            }
          }
        }
      }
      // Replays (deflated JSON).
      const replays = this.sql.prepare('SELECT rowid AS rid, data FROM game_replays').all() as {
        rid: number;
        data: Buffer;
      }[];
      for (const r of replays) {
        let text: string;
        try {
          text = zlib.inflateSync(r.data).toString('utf8');
        } catch {
          continue;
        }
        if (![...names.keys()].some((n) => text.includes(JSON.stringify(n)))) continue;
        const next = renameIn(parse(text), names, keyNames, teamNames);
        if (!next.changed) continue;
        this.sql
          .prepare('UPDATE game_replays SET data = ? WHERE rowid = ?')
          .run(zlib.deflateSync(Buffer.from(JSON.stringify(next.value), 'utf8')), r.rid);
        rows++;
      }
      this.sql
        .prepare(
          'INSERT INTO moderation_log (id, at, by_user, action, target_user, kind, ref, detail_json) VALUES (?, ?, ?, ?, ?, NULL, NULL, NULL)',
        )
        .run(randomId(), now, admin.id, 'erase', userId);
    })();

    const files = this.renameInFiles(names, keyNames, teamNames);
    for (const t of touched) this.events.forget(t);
    this.stats.clearCache();
    this.log.info(`account ${userId} anonymised by ${admin.id} (${rows} rows, ${files} files)`);
    return { displayName: neutral, rows, files };
  }

  /** Live map tracks and diagnostics under the data folder (gzip JSON). */
  private renameInFiles(
    names: Map<string, string>,
    keyNames: Map<string, string>,
    teamNames: ReadonlySet<string>,
  ): number {
    if (this.config.dataDir === ':memory:') return 0;
    let n = 0;
    const walk = (dir: string) => {
      let entries: fs.Dirent[];
      try {
        entries = fs.readdirSync(dir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const e of entries) {
        const file = path.join(dir, e.name);
        if (e.isDirectory()) {
          walk(file);
          continue;
        }
        const gz = file.endsWith('.gz');
        if (!gz && !file.endsWith('.json')) continue;
        try {
          const raw = fs.readFileSync(file);
          const text = (gz ? zlib.gunzipSync(raw) : raw).toString('utf8');
          if (![...names.keys()].some((x) => text.includes(JSON.stringify(x)))) continue;
          const r = renameIn(parse(text), names, keyNames, teamNames);
          if (!r.changed) continue;
          const out = Buffer.from(JSON.stringify(r.value), 'utf8');
          fs.writeFileSync(`${file}.tmp`, gz ? zlib.gzipSync(out) : out);
          fs.renameSync(`${file}.tmp`, file);
          n++;
        } catch (err) {
          this.log.warn(`anonymise ${file}: ${(err as Error).message}`);
        }
      }
    };
    walk(path.join(this.config.dataDir, 'spectate'));
    return n;
  }
}

@Controller()
export class PrivacyController {
  constructor(@Inject(PrivacyService) private readonly privacy: PrivacyService) {}

  /** The player's data as a JSON download (decision 376). */
  @Get('me/data')
  download(@CurrentUser() user: User, @Res() res: Response) {
    const data = this.privacy.exportData(user);
    const day = data.generatedAt.slice(0, 10);
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="my-data-${day}.json"`);
    res.setHeader('Cache-Control', 'no-store');
    res.end(JSON.stringify(data, null, 2));
  }

  /** Anonymises an account on the player's request (decision 377). */
  @AdminOnly()
  @Post('users/:id/erase')
  @HttpCode(200)
  erase(@CurrentUser() admin: User, @Param('id') id: string) {
    return this.privacy.erase(admin, id);
  }
}
