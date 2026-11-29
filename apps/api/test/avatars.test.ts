import { eq } from 'drizzle-orm';
import { afterEach, describe, expect, it } from 'vitest';
import type { RunningApi } from '../src/app.js';
import { avatarPath, AvatarsService } from '../src/auth/avatars.js';
import { DB, type Db } from '../src/db/database.js';
import { users } from '../src/db/schema.js';
import { Client, startApi } from './helpers.js';

let api: RunningApi | undefined;
afterEach(async () => {
  await api?.close();
  api = undefined;
});

const PIC = 'https://cdn.discordapp.com/avatars/123/abc_9.png?size=64';

describe('avatars through the website (decision 375)', () => {
  it('maps only Discord avatars to an address of the website', () => {
    expect(avatarPath({ id: 'u1', avatar: PIC })).toBe('/api/avatars/u1?v=abc_9');
    expect(avatarPath({ id: 'u1', avatar: null })).toBeNull();
    expect(avatarPath({ id: 'u1', avatar: 'https://example.org/x.png' })).toBeNull();
  });

  it('fetches the picture once, serves it to logged-in users and never leaks the CDN address', async () => {
    ({ api } = await startApi());
    const mario = await Client.login(api, 'Mario');
    const me = (await mario.get('/me')).body;
    api.app.get<Db>(DB).update(users).set({ avatar: PIC }).where(eq(users.id, me.id)).run();

    const calls: string[] = [];
    api.app.get(AvatarsService).fetcher = async (url) => {
      calls.push(String(url));
      return new Response(new Uint8Array([1, 2, 3]), { headers: { 'content-type': 'image/png' } });
    };
    const after = (await mario.get('/me')).body;
    expect(after.avatar).toBe(`/api/avatars/${me.id}?v=abc_9`);
    expect(JSON.stringify(after)).not.toContain('cdn.discordapp.com');

    const get = (c: string) =>
      fetch(`${api!.url}${after.avatar}`, { headers: c ? { Cookie: c } : {} });
    expect((await get('')).status).toBe(401);
    for (let i = 0; i < 2; i++) {
      const res = await get(mario.cookie);
      expect(res.status).toBe(200);
      expect(res.headers.get('content-type')).toBe('image/png');
      expect([...new Uint8Array(await res.arrayBuffer())]).toEqual([1, 2, 3]);
    }
    expect(calls).toEqual([PIC]);

    // Discord does not deliver: no picture (the website shows the initial).
    api.app.get(AvatarsService).fetcher = async () => new Response('nope', { status: 404 });
    const anna = await Client.login(api, 'Anna');
    const annaId = (await anna.get('/me')).body.id;
    api.app.get<Db>(DB).update(users).set({ avatar: PIC }).where(eq(users.id, annaId)).run();
    expect((await anna.get(`/avatars/${annaId}`)).status).toBe(404);
  });
});
