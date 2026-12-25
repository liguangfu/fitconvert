/**
 * Pace maths for the programmatic `/pace/{race}-in-{time}/` pages.
 *
 * Every function here mirrors the Rust generator exactly, including rounding
 * and the "no leading zero on hours" clock format. These pages are indexed, so
 * a change in the last digit would rewrite the content of pages that already
 * rank. Port faithfully; do not "improve" the rounding.
 */
import type { Race } from './schema';

/** `3:30:00` when there are hours, `4:58` when there are not. */
export function clock(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  return h > 0
    ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
    : `${m}:${String(s).padStart(2, '0')}`;
}

/** Pace as `m:ss` per unit, rounded to the nearest second. */
export function pace(secondsPerUnit: number): string {
  const total = Math.round(secondsPerUnit);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

/** URL fragment for a goal time: `3h30`, `2h`, `45min`. */
export function timeSlug(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  if (h > 0) {
    return m === 0 ? `${h}h` : `${h}h${String(m).padStart(2, '0')}`;
  }
  return `${m}min`;
}

/** Full slug for one goal page, e.g. `marathon-in-3h30`. */
export function goalSlug(race: Race, seconds: number): string {
  return `${race.slug}-in-${timeSlug(seconds)}`;
}

/** One row of the kilometre split table. */
export interface Split {
  km: number | string;
  split: string;
  cumulative: string;
}

/**
 * Kilometre splits for a goal time.
 *
 * Returns the rows, whether a trailing partial kilometre exists, and the
 * distance of that partial in kilometres as a fixed 3-decimal string.
 */
export function buildSplits(
  meters: number,
  seconds: number,
): { splits: Split[]; partial: boolean; partialLabel: string } {
  const rows: Split[] = [];
  const full = Math.floor(meters / 1000);
  const pacePerKm = (seconds / meters) * 1000;

  for (let km = 1; km <= full; km += 1) {
    const cumulative = Math.round(km * pacePerKm);
    rows.push({
      km,
      split: clock(Math.round(pacePerKm)),
      cumulative: clock(cumulative),
    });
  }

  const remainder = meters / 1000 - full;
  const hasPartial = remainder > 0.001;
  if (hasPartial) {
    const previous = Math.round(full * pacePerKm);
    rows.push({
      km: (full + remainder).toFixed(3),
      split: clock(Math.max(0, seconds - previous)),
      cumulative: clock(seconds),
    });
  }

  return { splits: rows, partial: hasPartial, partialLabel: remainder.toFixed(3) };
}

/** Per-kilometre and per-mile pace labels for a goal time. */
export function paceLabels(race: Race, seconds: number): {
  paceLabel: string;
  paceMileLabel: string;
} {
  return {
    paceLabel: pace((seconds / race.meters) * 1000),
    paceMileLabel: pace((seconds / race.meters) * 1609.344),
  };
}

/** Distance in kilometres as a fixed 3-decimal string. */
export function distanceLabel(race: Race): string {
  return (race.meters / 1000).toFixed(3);
}

/**
 * Distance in kilometres for prose, without trailing zeros: `42.195`,
 * `21.0975`, `10`. `distanceLabel` is fixed-width because it is printed in the
 * stat grid; this one is read inside a sentence.
 */
export function distanceProse(race: Race): string {
  return String(Number((race.meters / 1000).toFixed(4)));
}

/** Average speed in km/h as a fixed 2-decimal string. */
export function speedLabel(race: Race, seconds: number): string {
  return (race.meters / 1000 / (seconds / 3600)).toFixed(2);
}

/** Replace `{placeholder}` tokens in a copy template. */
export function fill(
  template: string,
  replacements: Record<string, string>,
): string {
  let out = template;
  for (const [key, value] of Object.entries(replacements)) {
    out = out.split(`{${key}}`).join(value);
  }
  return out;
}

/** One goal-time page within a race. */
export interface GoalPage {
  path: string;
  seconds: number;
  timeLabel: string;
  paceLabel: string;
  paceMileLabel: string;
  distanceLabel: string;
  speedLabel: string;
}

/** A race with every goal-time page it generates. */
export interface RaceWithGoals {
  slug: string;
  name: string;
  title: string;
  meters: number;
  distanceLabel: string;
  summary: string;
  notes: Array<{ title: string; text: string }>;
  count: number;
  fastest: string;
  slowest: string;
  pages: GoalPage[];
}

/** Expand one race into its goal-time pages. */
export function raceWithGoals(race: Race): RaceWithGoals {
  const pages: GoalPage[] = race.times.map((seconds) => {
    const { paceLabel, paceMileLabel } = paceLabels(race, seconds);
    return {
      path: `/pace/${goalSlug(race, seconds)}/`,
      seconds,
      timeLabel: clock(seconds),
      paceLabel,
      paceMileLabel,
      distanceLabel: distanceLabel(race),
      speedLabel: speedLabel(race, seconds),
    };
  });

  return {
    slug: race.slug,
    name: race.name,
    title: race.title,
    meters: race.meters,
    distanceLabel: `${distanceLabel(race)} km`,
    summary: race.summary,
    notes: race.notes,
    count: pages.length,
    fastest: pages[0]?.timeLabel ?? '',
    slowest: pages[pages.length - 1]?.timeLabel ?? '',
    pages,
  };
}

/** Every race expanded, used for cross-linking between race index pages. */
export function allRacesWithGoals(races: Race[]): RaceWithGoals[] {
  return races.map(raceWithGoals);
}
