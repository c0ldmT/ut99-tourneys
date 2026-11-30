import {
  botStrength,
  DEVELOP_COST,
  gameChance,
  SKILL_STRENGTH,
  VALUE_WEIGHTS,
  valueScore,
} from '@tourney/udt';

/**
 * "What the values do" (decision 391): the Dream Team's game model in numbers for one bot. A
 * bot's strength is its skill step (`SKILL_STRENGTH`) × a value factor of 0.85-1.15 (accuracy,
 * strafing and alertness weighted by `VALUE_WEIGHTS`) × its traits; a 1v1 is won with
 * A³ / (A³ + B³). So a skill step, maxed values and one development point compare directly.
 */

export type HelpValue = 'accuracy' | 'alertness' | 'strafing';
export const HELP_VALUES: readonly HelpValue[] = ['accuracy', 'strafing', 'alertness'];

/** One development step: what it costs, how much stronger the bot gets, its 1v1 chance after. */
export interface HelpGain {
  points: number;
  /** Strength gained, in % of the bot now. */
  pct: number;
  /** 1v1 win chance (0..1) of the bot after the step against the bot now. */
  chance: number;
}

export interface ValueHelp {
  skill: number;
  /** The values on the 0..100 scale. */
  values: Record<HelpValue, number>;
  /** Skill +1 (none at Godlike). */
  skillUp: HelpGain | null;
  /** Every value to 100 (none when they are there). */
  maxed: HelpGain | null;
  /** Strength gained per development point (% of the bot now; 0 at the top). */
  perPoint: Record<HelpValue | 'skillStep', number>;
}

const pct = (v: number | undefined) => Math.round(((v ?? 0) + 1) * 50);
const round1 = (n: number) => Math.round(n * 10) / 10;

function gain(points: number, factor: number): HelpGain {
  return { points, pct: round1((factor - 1) * 100), chance: gameChance(factor, 1, 1) };
}

/** The numbers for a bot of `skill` (0-7) with its values (-1..1, as the roster keeps them). */
export function valueHelp(
  skill: number,
  values: Partial<Record<HelpValue, number>> = {},
): ValueHelp {
  const s = Math.max(0, Math.min(7, Math.round(skill)));
  const score = valueScore(values);
  const now = botStrength(s, score);
  const skillUp = s < 7 ? gain(DEVELOP_COST.skill, botStrength(s + 1, score) / now) : null;
  const left = HELP_VALUES.reduce((n, k) => n + Math.ceil((100 - pct(values[k])) / 5), 0);
  const maxed = left > 0 ? gain(left, botStrength(s, 1) / now) : null;
  // +5 on the 0..100 scale is +0.1 of -1..1, half of it in the 0..1 score
  const point = (k: HelpValue) =>
    pct(values[k]) >= 100
      ? 0
      : round1(((0.3 * VALUE_WEIGHTS[k] * 0.05) / (0.85 + 0.3 * score)) * 100);
  return {
    skill: s,
    values: {
      accuracy: pct(values.accuracy),
      alertness: pct(values.alertness),
      strafing: pct(values.strafing),
    },
    skillUp,
    maxed,
    perPoint: {
      skillStep: skillUp ? round1(skillUp.pct / skillUp.points) : 0,
      accuracy: point('accuracy'),
      strafing: point('strafing'),
      alertness: point('alertness'),
    },
  };
}

/** Strength gain of each skill step (%), from step 0→1 to 6→7. */
export const SKILL_STEPS: readonly number[] = SKILL_STRENGTH.slice(1).map((v, i) =>
  Math.round((v / SKILL_STRENGTH[i]! - 1) * 100),
);
