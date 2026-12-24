/**
 * Loads and validates the JSON content model.
 *
 * Everything here is synchronous and build-time only: Astro runs `getStaticPaths`
 * and page frontmatter in Node, so none of this reaches the browser.
 */
import { z } from 'astro/zod';

import siteJson from '../data/site.json';
import toolsJson from '../data/tools.json';
import convertJson from '../data/convert.json';
import paceJson from '../data/pace.json';
import homeJson from '../data/home.json';

import {
  convertSchema,
  homeSchema,
  paceSchema,
  siteSchema,
  toolSchema,
  type Category,
  type ConvertData,
  type Home,
  type PaceData,
  type Site,
  type Tool,
} from './schema';

export const site: Site = siteSchema.parse(siteJson);
export const tools: Tool[] = z.array(toolSchema).parse(toolsJson);
export const convert: ConvertData = convertSchema.parse(convertJson);
export const pace: PaceData = paceSchema.parse(paceJson);
export const home: Home = homeSchema.parse(homeJson);

/** Look up a tool by slug. */
export function tool(slug: string): Tool | undefined {
  return tools.find((t) => t.slug === slug);
}

/** Look up a tool by slug, failing the build when it is missing. */
export function requireTool(slug: string): Tool {
  const found = tool(slug);
  if (!found) throw new Error(`tools.json is missing the "${slug}" tool`);
  return found;
}

/** Display name for a format key, e.g. `fit` -> `FIT`. */
export function formatName(key: string): string {
  return convert.formats[key]?.name ?? key.toUpperCase();
}

/** URL slug for a conversion pair, e.g. `fit-to-gpx`. */
export function pairSlug(from: string, to: string): string {
  return `${from}-to-${to}`;
}

/** Tools grouped by category, in the order the categories are declared. */
export function groupedTools(): Array<Category & { tools: Tool[] }> {
  return site.categories.map((category) => ({
    ...category,
    tools: tools.filter((t) => t.category === category.id),
  }));
}

/** Cards for the conversion pairs. */
export function pairCards(): Array<{
  slug: string;
  fromName: string;
  toName: string;
  blurb: string;
}> {
  return convert.pairs.map((pair) => ({
    slug: pairSlug(pair.from, pair.to),
    fromName: formatName(pair.from),
    toName: formatName(pair.to),
    blurb: pair.lede,
  }));
}

/** Slim tool references for the "Related tools" block. */
export function relatedTools(
  slugs: string[],
): Array<{ path: string; h1: string; lede: string }> {
  return slugs
    .map((slug) => tool(slug))
    .filter((t): t is Tool => Boolean(t))
    .map((t) => ({ path: t.path, h1: t.h1, lede: t.lede }));
}
