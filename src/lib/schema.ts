/**
 * Build-time content model.
 *
 * The JSON files under `src/data/` are the single source of truth for every
 * page's copy, SEO metadata and structured data. They are validated here with
 * zod so a typo in a field name fails the build instead of silently rendering
 * an empty page — the Rust generator had no such check.
 */
import { z } from 'astro/zod';

export const linkSchema = z.object({
  label: z.string(),
  href: z.string(),
});

export const qaSchema = z.object({
  q: z.string(),
  a: z.string(),
});

export const stepSchema = z.object({
  title: z.string(),
  text: z.string(),
});

export const categorySchema = z.object({
  id: z.string(),
  name: z.string(),
  blurb: z.string(),
});

export const footerColumnSchema = z.object({
  title: z.string(),
  links: z.array(linkSchema),
});

export const siteSchema = z.object({
  name: z.string(),
  domain: z.string(),
  baseUrl: z.string(),
  tagline: z.string(),
  description: z.string(),
  locale: z.string(),
  themeColor: z.string(),
  nav: z.array(linkSchema),
  categories: z.array(categorySchema),
  footer: z.object({
    columns: z.array(footerColumnSchema),
    note: z.string(),
  }),
});

export const toolSchema = z.object({
  slug: z.string(),
  path: z.string(),
  category: z.string(),
  badge: z.string(),
  title: z.string(),
  description: z.string(),
  h1: z.string(),
  lede: z.string(),
  workbench: z.string(),
  scripts: z.array(z.string()),
  steps: z.array(stepSchema),
  faq: z.array(qaSchema),
  related: z.array(z.string()),
});

export const convertSchema = z.object({
  formats: z.record(
    z.string(),
    z.object({ name: z.string(), long: z.string() }),
  ),
  pairs: z.array(
    z.object({
      from: z.string(),
      to: z.string(),
      title: z.string(),
      description: z.string(),
      h1: z.string(),
      lede: z.string(),
      faq: z.array(qaSchema),
    }),
  ),
});

export const raceSchema = z.object({
  slug: z.string(),
  name: z.string(),
  title: z.string(),
  meters: z.number(),
  times: z.array(z.number()),
  /** Prose shown on the `/pace/{race}/` index page. */
  summary: z.string(),
  /** Pacing advice blocks shown on the `/pace/{race}/` index page. */
  notes: z.array(stepSchema),
});

export const paceSchema = z.object({
  races: z.array(raceSchema),
  pageTitle: z.string(),
  pageDescription: z.string(),
  pageH1: z.string(),
  pageLede: z.string(),
  faq: z.array(qaSchema),
});

export const homeSchema = z.object({
  heroTitle: z.string(),
  heroLede: z.string(),
  primaryCta: linkSchema,
  secondaryCta: linkSchema,
  trust: z.array(z.string()),
  features: z.array(z.object({ title: z.string(), text: z.string() })),
  faq: z.array(qaSchema),
});

export type Link = z.infer<typeof linkSchema>;
export type Qa = z.infer<typeof qaSchema>;
export type Step = z.infer<typeof stepSchema>;
export type Category = z.infer<typeof categorySchema>;
export type Site = z.infer<typeof siteSchema>;
export type Tool = z.infer<typeof toolSchema>;
export type ConvertData = z.infer<typeof convertSchema>;
export type ConvertPair = ConvertData['pairs'][number];
export type Race = z.infer<typeof raceSchema>;
export type PaceData = z.infer<typeof paceSchema>;
export type Home = z.infer<typeof homeSchema>;
