/**
 * `robots.txt`.
 *
 * A plain static file would be simpler, but generating it keeps the sitemap URL
 * in one place with the rest of the site metadata.
 */
import type { APIRoute } from 'astro';
import { site } from '../lib/data';

export const prerender = true;

export const GET: APIRoute = () =>
  new Response(`User-agent: *\nAllow: /\n\nSitemap: ${site.baseUrl}/sitemap.xml\n`, {
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  });
