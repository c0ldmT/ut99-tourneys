import { Controller, Get, Inject, Injectable, Param, Res } from '@nestjs/common';
import type { Response } from 'express';
import { eq } from 'drizzle-orm';
import { CLOCK, type ApiClock } from '../config.js';
import { DB, type Db } from '../db/database.js';
import { users } from '../db/schema.js';
import { notFound } from '../common/http.js';

/**
 * Discord avatars through the website (decision 375): the browser loads `/api/avatars/<user>`
 * and never connects to Discord's CDN. The server fetches the picture once and keeps it in
 * memory for a day; the address carries the avatar hash, so a new avatar is a new address.
 */
const DISCORD_AVATAR =
  /^https:\/\/cdn\.discordapp\.com\/avatars\/\d+\/([A-Za-z0-9_]+)\.(png|webp|gif)(\?size=\d+)?$/;
const KEEP_MS = 86_400_000;
const MAX_ENTRIES = 500;
const MAX_BYTES = 512 * 1024;

/** The address of a user's avatar on this website (null without one). */
export function avatarPath(u: { id: string; avatar: string | null }): string | null {
  const m = u.avatar ? DISCORD_AVATAR.exec(u.avatar) : null;
  return m ? `/api/avatars/${encodeURIComponent(u.id)}?v=${m[1]}` : null;
}

interface Cached {
  url: string;
  type: string;
  data: Buffer;
  at: number;
}

@Injectable()
export class AvatarsService {
  /** Replaceable in tests. */
  fetcher: typeof fetch = (input, init) => fetch(input, init);
  private readonly cache = new Map<string, Cached>();

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CLOCK) private readonly clock: ApiClock,
  ) {}

  /** The picture of a user, null if there is none or Discord does not deliver it. */
  async get(userId: string): Promise<{ type: string; data: Buffer } | null> {
    const row = this.db
      .select({ avatar: users.avatar })
      .from(users)
      .where(eq(users.id, userId))
      .get();
    const url = row?.avatar;
    if (!url || !DISCORD_AVATAR.test(url)) return null;
    const now = this.clock.now();
    const hit = this.cache.get(userId);
    if (hit && hit.url === url && now - hit.at < KEEP_MS) return hit;
    try {
      const res = await this.fetcher(url, { signal: AbortSignal.timeout(5000) });
      const type = res.headers.get('content-type') ?? '';
      if (!res.ok || !type.startsWith('image/')) return null;
      const data = Buffer.from(await res.arrayBuffer());
      if (data.length > MAX_BYTES) return null;
      const entry = { url, type, data, at: now };
      this.cache.delete(userId);
      this.cache.set(userId, entry);
      if (this.cache.size > MAX_ENTRIES) this.cache.delete(this.cache.keys().next().value!);
      return entry;
    } catch {
      return null;
    }
  }
}

@Controller('avatars')
export class AvatarsController {
  constructor(@Inject(AvatarsService) private readonly avatars: AvatarsService) {}

  @Get(':id')
  async avatar(@Param('id') id: string, @Res() res: Response) {
    const pic = await this.avatars.get(id);
    if (!pic) throw notFound('avatar');
    res.setHeader('Content-Type', pic.type);
    res.setHeader('Cache-Control', 'private, max-age=86400');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.end(pic.data);
  }
}
