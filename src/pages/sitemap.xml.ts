/**
 * `sitemap.xml`, generated from the same data that produces the pages, so a new
 * tool or conversion pair can never be missing from the sitemap.
 */
import type { APIRoute } from 'astro';
import { site } from '../lib/data';
import { sitemapEntries } from '../lib/sitemap';

export const prerender = true;

const escapeXml = (value: string) =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export const GET: APIRoute = () => {
  const lastmod = new Date().toISOString().slice(0, 10);

  const body = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...sitemapEntries().flatMap((entry) => [
      '  <url>',
      `    <loc>${escapeXml(`${site.baseUrl}${entry.path}`)}</loc>`,
      `    <lastmod>${lastmod}</lastmod>`,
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
