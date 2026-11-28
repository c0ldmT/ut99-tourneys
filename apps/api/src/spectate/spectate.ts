import { SPECTATE_HZ_MAX, SPECTATE_HZ_MIN } from '@tourney/protocol';
import { z } from 'zod';

/**
 * Live map (decision 341): marked experimental on the website while this is true. Once it has
 * proven itself, set it to false: the switch in the settings stays, the "experimental" marks go.
 */
export const SPECTATE_EXPERIMENTAL = true;

/** Website setting `spectate`: the live map on or off, samples per second the mod sends. */
export const SpectateSettingsSchema = z.object({
  enabled: z.boolean().default(false),
  hz: z.number().int().min(SPECTATE_HZ_MIN).max(SPECTATE_HZ_MAX).default(4),
});
export type SpectateSettings = z.infer<typeof SpectateSettingsSchema>;

/** Samples per second the bridges are asked for (0 = off). */
export function spectateHz(s: { spectate: SpectateSettings }): number {
  return s.spectate.enabled ? s.spectate.hz : 0;
}

/** What the website's config tells the browser. */
export function spectateConfig(s: { spectate: SpectateSettings }) {
  return { enabled: s.spectate.enabled, experimental: SPECTATE_EXPERIMENTAL };
}
