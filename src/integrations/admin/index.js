import { fileURLToPath } from 'node:url';
import { embedRepository } from './embed-repository.mjs';

export default function admin() {
  let command = 'build';
  let shouldGenerateSnapshot = false;

  return {
    name: 'astraeuscms-admin',
    hooks: {
      'astro:config:setup': ({ command: currentCommand, isRestart, injectRoute, updateConfig }) => {
        command = currentCommand;
        shouldGenerateSnapshot = currentCommand === 'build' || (currentCommand === 'dev' && !isRestart);

        injectRoute({
          pattern: '/admin',
          entrypoint: new URL('./page.astro', import.meta.url),
        });

        updateConfig({
          vite: {
            define: { global: 'globalThis' },
            resolve: { alias: { buffer: 'buffer/' } },
          },
        });
      },
      'astro:config:done': async ({ config, logger }) => {
        if (!shouldGenerateSnapshot) return;

        await embedRepository({
          root: fileURLToPath(config.root),
          publicDir: fileURLToPath(config.publicDir),
          allowDirty: command === 'dev',
        });
        logger.info(`Created Git snapshot for ${command}.`);
      },
    },
  };
}
