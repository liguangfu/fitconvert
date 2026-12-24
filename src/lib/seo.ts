/**
 * Structured data and page metadata.
 *
 * The shapes here mirror what the Rust generator emitted. Key order inside a
 * JSON-LD object is not semantically meaningful, so the verification step
 * compares parsed objects rather than raw strings.
 */
import { site } from './data';
import type { Qa, Tool } from './schema';

export interface PageMeta {
  title: string;
  description: string;
  /** Absolute path with a trailing slash, e.g. `/tools/repair-fit/`. */
  path: string;
  /** Visible page heading. */
  h1?: string;
  /** Visible intro paragraph under the heading. */
  lede?: string;
  ogType?: string;
  noindex?: boolean;
}

export interface Crumb {
  label: string;
  /** Omit for the current page. */
  href?: string;
}

export function websiteJsonLd(): Record<string, unknown> {
  return {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    name: site.name,
    url: site.baseUrl,
    description: site.description,
  };
}

export function webAppJsonLd(
  name: string,
  path: string,
  description: string,
): Record<string, unknown> {
  return {
    '@context': 'https://schema.org',
    '@type': 'WebApplication',
    name,
    url: `${site.baseUrl}${path}`,
    description,
    applicationCategory: 'UtilitiesApplication',
    operatingSystem: 'Any',
    browserRequirements: 'Requires JavaScript',
    isAccessibleForFree: true,
    offers: {
      '@type': 'Offer',
      price: '0',
      priceCurrency: 'USD',
    },
  };
}

export function toolJsonLd(tool: Tool): Record<string, unknown> {
  return webAppJsonLd(tool.h1, tool.path, tool.description);
}

/** Omit the FAQ block entirely when a page has no questions. */
export function faqJsonLd(faq: Qa[]): Record<string, unknown> | null {
  if (!faq.length) return null;
  return {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: faq.map((item) => ({
      '@type': 'Question',
      name: item.q,
      acceptedAnswer: {
        '@type': 'Answer',
        text: item.a,
      },
    })),
  };
}

/** Breadcrumbs with absolute `item` URLs, as Google requires. */
export function breadcrumbJsonLd(crumbs: Crumb[]): Record<string, unknown> {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: crumbs.map((crumb, index) => {
      const entry: Record<string, unknown> = {
        '@type': 'ListItem',
        position: index + 1,
        name: crumb.label,
      };
      if (crumb.href) entry.item = `${site.baseUrl}${crumb.href}`;
      return entry;
    }),
  };
}

/** Drop nulls so an empty FAQ never emits an empty `FAQPage`. */
export function jsonLdBlocks(
  ...blocks: Array<Record<string, unknown> | null>
): Array<Record<string, unknown>> {
  return blocks.filter((block): block is Record<string, unknown> => block !== null);
}
