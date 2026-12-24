import { defineConfig } from 'astro/config';

export default defineConfig({
  site: 'https://sportfitfile.com',

  // `directory` emits `/tools/repair-fit/index.html`, which is what the
  // trailing-slash canonicals, the sitemap and Cloudflare's directory
  // redirects all assume. Do not switch to `file`.
  build: {
    format: 'directory',
  },

  vite: {
    build: {
      // Every browser script on this site is a classic script that publishes
      // itself on the global namespace (root.Fit, globalThis.UI, ...). They are
      // loaded with `defer` in a fixed order, so they must be emitted as real
      // files, byte for byte.
      //
      // Vite inlines anything under `assetsInlineLimit` (4 KB by default) as a
      // base64 data: URI. That would silently break long-term caching for the
      // small ones — config.js is 16 lines — and turn them into something the
      // rest of the site was never written against. Emit everything as a file.
      assetsInlineLimit: 0,

      // Keep the content hash in the emitted filename so `_headers` can serve
      // `/_astro/*` as immutable.
      rollupOptions: {
        output: {
          entryFileNames: '_astro/[name].[hash].js',
          chunkFileNames: '_astro/[name].[hash].js',
          assetFileNames: '_astro/[name].[hash][extname]',
        },
      },
    },
  },
});
