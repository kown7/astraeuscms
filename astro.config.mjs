// @ts-check
import { defineConfig } from 'astro/config';

import cloudflare from '@astrojs/cloudflare';

// https://astro.build/config
export default defineConfig({
  base: process.env.ASTRO_BASE ?? '/',
  session: false,

  vite: {
      define: {
          global: 'globalThis',
      },
      resolve: {
          alias: {
              buffer: 'buffer/',
          },
      },
  },

  // WebContainers can preview the static site without Cloudflare's workerd runtime.
  ...(process.env.ASTRAEUSCMS_PREVIEW_BUILD === '1' ? {} : { adapter: cloudflare() }),
});
