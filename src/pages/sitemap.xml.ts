/**
 * `sitemap.xml`, generated from the same data that produces the pages, so a new
 * tool or conversion pair can never be missing from the sitemap.
 *
 * No `lastmod`: the content model has no per-page modification dates, and
 * stamping every URL with the build date is worse than omitting the field —
 * Google treats an unreliable `lastmod` as a signal to distrust the sitemap.
 * Add a real `updated` field to the data and emit it here when there is one.
 */
import type { APIRoute } from 'astro';
import { site } from '../lib/data';
import { sitemapEntries } from '../lib/sitemap';

export const prerender = true;

const escapeXml = (value: string) =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export const GET: APIRoute = () => {
  const body = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...sitemapEntries().flatMap((entry) => [
      '  <url>',
      `    <loc>${escapeXml(`${site.baseUrl}${entry.path}`)}</loc>`,
      `    <priority>${entry.priority.toFixed(1)}</priority>`,
      '  </url>',
    ]),
    '</urlset>',
    '',
  ].join('\n');

  return new Response(body, {
    headers: { 'Content-Type': 'application/xml; charset=utf-8' },
  });
};
