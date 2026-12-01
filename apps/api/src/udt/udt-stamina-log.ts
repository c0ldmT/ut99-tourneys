import type { Db } from '../db/database.js';
import { udtStaminaLog } from '../db/schema.js';

/** Why a roster bot's stamina changed (decision 371). */
export type StaminaReason = 'game' | 'challenge' | 'day' | 'rest' | 'auto' | 'brawl';

export interface StaminaChange {
  season: number;
  userId: string;
  botId: string;
  at: string;
  delta: number;
  after: number;
  reason: StaminaReason;
  ref?: string | null;
  games?: number | null;
}

/**
 * Writes changes of roster bots' stamina into the log (decision 371). A plain function, so the
 * services that change stamina (rewards, challenges, market day, rest) need no new dependency;
 * changes of 0 are left out.
 */
export function logStamina(db: Db, changes: readonly StaminaChange[]): void {
  const rows = changes.filter((c) => c.delta !== 0);
  if (!rows.length) return;
  db.insert(udtStaminaLog)
    .values(
      rows.map((c) => ({
        season: c.season,
        userId: c.userId,
        botId: c.botId,
        at: c.at,
        delta: Math.round(c.delta),
        after: Math.round(c.after),
        reason: c.reason,
        ref: c.ref ?? null,
        games: c.games ?? null,
      })),
    )
    .run();
}
