import { Inject, Injectable } from '@nestjs/common';
import { and, asc, eq, isNull } from 'drizzle-orm';
import { CLOCK, CONFIG, type ApiClock, type ApiConfig } from '../config.js';
import { DB, type Db } from '../db/database.js';
import { userNotices, users } from '../db/schema.js';
import { newJoinToken, randomId } from '../common/ids.js';
import { conflict, badRequest, notFound } from '../common/http.js';
import { nameKey, sanitizeName, uniqueName } from '../common/names.js';
import { LATEST_PATCH } from '../common/patch-notes.js';
import { avatarPath } from './avatars.js';

export type User = typeof users.$inferSelect;

export interface PublicUser {
  id: string;
  displayName: string;
  username: string;
  /** Through this website (decision 375), never Discord's CDN directly. */
  avatar: string | null;
  isAdmin: boolean;
}

export const publicUser = (u: User): PublicUser => ({
  id: u.id,
  displayName: u.displayName,
  username: u.username,
  avatar: avatarPath(u),
  isAdmin: u.isAdmin,
});

export interface ExternalIdentity {
  discordId: string;
  username: string;
  /** Preferred in-game name for new users. */
  displayName: string;
  avatar?: string | null;
}

@Injectable()
export class UsersService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CONFIG) private readonly config: ApiConfig,
    @Inject(CLOCK) private readonly clock: ApiClock,
  ) {}

  /** Notices the user has not seen yet (shown once after login, oldest first). */
  notices(userId: string): { id: string; kind: string; data: Record<string, unknown> }[] {
    return this.db
      .select()
      .from(userNotices)
      .where(and(eq(userNotices.userId, userId), isNull(userNotices.seenAt)))
      .orderBy(asc(userNotices.createdAt))
      .all()
      .map((n) => ({ id: n.id, kind: n.kind, data: parseData(n.dataJson) }));
  }

  /** Marks a notice as seen (it does not come again). */
  seeNotice(userId: string, id: string): void {
    this.db
      .update(userNotices)
      .set({ seenAt: new Date(this.clock.now()).toISOString() })
      .where(and(eq(userNotices.id, id), eq(userNotices.userId, userId)))
      .run();
  }

  /** The user saw the patch notes up to `id` (never backwards, not above the latest). */
  seePatch(userId: string, id: number): number {
    const u = this.require(userId);
    const seen = Math.max(u.patchSeen, Math.min(Math.floor(id), LATEST_PATCH));
    if (seen !== u.patchSeen)
      this.db.update(users).set({ patchSeen: seen }).where(eq(users.id, userId)).run();
    return seen;
  }

  /** Adds a notice for a user. */
  notify(userId: string, kind: string, data: Record<string, unknown> = {}): void {
    this.db
      .insert(userNotices)
      .values({
        id: `n${randomId(12)}`,
        userId,
        kind,
        dataJson: JSON.stringify(data),
        createdAt: new Date(this.clock.now()).toISOString(),
      })
      .run();
  }

  private now() {
    return new Date(this.clock.now()).toISOString();
  }

  byId(id: string): User | undefined {
    return this.db.select().from(users).where(eq(users.id, id)).get();
  }

  require(id: string): User {
    const u = this.byId(id);
    if (!u) throw notFound('user');
    return u;
  }

  list(): User[] {
    return this.db.select().from(users).orderBy(asc(users.displayKey)).all();
  }

  private nameTaken = (key: string) =>
    this.db.select({ id: users.id }).from(users).where(eq(users.displayKey, key)).get() !==
    undefined;

  /** Creates the user on first login, refreshes profile data afterwards. */
  login(identity: ExternalIdentity, opts: { admin?: boolean } = {}): User {
    const now = this.now();
    const forcedAdmin =
      this.config.adminDiscordIds.includes(identity.discordId) || opts.admin === true;
    const existing = this.db
      .select()
      .from(users)
      .where(eq(users.discordId, identity.discordId))
      .get();
    if (existing) {
      this.db
        .update(users)
        .set({
          username: identity.username,
          avatar: identity.avatar ?? existing.avatar,
          lastLoginAt: now,
          lastSeenAt: now,
          isAdmin: existing.isAdmin || forcedAdmin,
        })
        .where(eq(users.id, existing.id))
        .run();
      return this.require(existing.id);
    }
    const displayName = uniqueName(identity.displayName || identity.username, this.nameTaken);
    const id = randomId(12);
    this.db
      .insert(users)
      .values({
        id,
        discordId: identity.discordId,
        username: identity.username,
        displayName,
        displayKey: nameKey(displayName),
        avatar: identity.avatar ?? null,
        isAdmin: forcedAdmin,
        joinToken: newJoinToken(),
        createdAt: now,
        lastLoginAt: now,
        lastSeenAt: now,
        // A new user has nothing to catch up on (decision 243).
        patchSeen: LATEST_PATCH,
      })
      .run();
    return this.require(id);
  }

  setDisplayName(userId: string, raw: string): User {
    const name = sanitizeName(raw);
    if (name.length < 2) throw badRequest('name must have at least 2 printable ASCII characters');
    const key = nameKey(name);
    const owner = this.db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.displayKey, key))
      .get();
    if (owner && owner.id !== userId) throw conflict('the name {name} is already taken', { name });
    this.db
      .update(users)
      .set({ displayName: name, displayKey: key })
      .where(eq(users.id, userId))
      .run();
    return this.require(userId);
  }

  setNotifyDm(userId: string, on: boolean): User {
    this.db.update(users).set({ notifyDm: on }).where(eq(users.id, userId)).run();
    return this.require(userId);
  }

  rotateToken(userId: string): User {
    this.db.update(users).set({ joinToken: newJoinToken() }).where(eq(users.id, userId)).run();
    return this.require(userId);
  }

  setAdmin(userId: string, isAdmin: boolean): User {
    this.require(userId);
    this.db.update(users).set({ isAdmin }).where(eq(users.id, userId)).run();
    return this.require(userId);
  }
}

function parseData(json: string | null): Record<string, unknown> {
  try {
    const v: unknown = json ? JSON.parse(json) : {};
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}
