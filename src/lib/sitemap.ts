/**
 * Sitemap entries, kept in one place so `sitemap.xml` and any future
 * cross-linking helper agree on which URLs exist and how much they matter.
 *
 * Priorities mirror the Rust generator exactly. They are only a hint to
 * crawlers, but changing them arbitrarily would make the two builds
 * incomparable during the migration.
 */
import { convert, pace, tools, pairSlug } from './data';
import { allRacesWithGoals } from './pace';

export interface SitemapEntry {
  path: string;
  priority: number;
}

export function sitemapEntries(): SitemapEntry[] {
  const entries: SitemapEntry[] = [];

  entries.push({ path: '/', priority: 1.0 });
  entries.push({ path: '/tools/', priority: 0.9 });

  for (const tool of tools) {
    if (tool.slug === 'convert') continue; // rendered at /convert/ below
    entries.push({ path: tool.path, priority: 0.9 });
  }

  entries.push({ path: '/convert/', priority: 0.9 });

  for (const pair of convert.pairs) {
    entries.push({ path: `/convert/${pairSlug(pair.from, pair.to)}/`, priority: 0.8 });
  }

  for (const race of allRacesWithGoals(pace.races)) {
    for (const goal of race.pages) {
      entries.push({ path: goal.path, priority: 0.7 });
    }
    entries.push({ path: `/pace/${race.slug}/`, priority: 0.7 });
  }

  entries.push({ path: '/pace/', priority: 0.8 });
  entries.push({ path: '/about/', priority: 0.4 });
  entries.push({ path: '/privacy/', priority: 0.4 });

  return entries;
}
