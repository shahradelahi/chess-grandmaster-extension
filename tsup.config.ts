import { promises } from 'node:fs';
import { defineConfig } from 'tsup';

import pkg from './package.json';

const isChrome = process.env['TARGET'] === 'chrome';
const isMarketplace = process.env['RELEASE'] === 'marketplace';

export default defineConfig({
  clean: true,
  splitting: false,
  treeshake: 'safest',
  define: {
    'import.meta.env.IS_MARKETPLACE': JSON.stringify(isMarketplace),
  },
  entry: {
    background: 'src/background.ts',
    content: 'src/content.ts',
    grandmaster: 'src/grandmaster.ts',
    popup: 'src/popup/popup.ts',
    ...(isChrome ? { offscreen: 'src/offscreen.ts' } : {}),
    ...(isMarketplace ? {} : { hook: 'src/hook.ts' }),
  },
  noExternal: Object.keys(pkg.dependencies),
  format: ['iife'],
  outExtension() {
    return { js: '.js' };
  },
  target: 'esnext',
  outDir: 'dist',
  platform: 'browser',
  async onSuccess() {
    const files = await promises.readdir('data');
    await Promise.all(
      files.map(async (file) => {
        if (file === 'manifest.json') return;
        if (!isChrome && file.includes('offscreen')) return;
        await promises.cp(`data/${file}`, `dist/${file}`, {
          recursive: true,
          dereference: true,
        });
      })
    );

    // Copy Popup assets
    await promises.copyFile('src/popup/popup.html', 'dist/popup.html');
    await promises.copyFile('src/popup/popup.css', 'dist/popup.css');
    await promises.copyFile('src/styles.css', 'dist/styles.css');

    // Process Manifest
    const manifestContent = await promises.readFile('data/manifest.json', 'utf-8');
    const manifest = JSON.parse(manifestContent);

    if (isMarketplace) {
      manifest.name = 'Chess Grandmaster: Coach';
      manifest.description = 'Analyze your games and learn from mistakes.';
      manifest.web_accessible_resources[0].resources =
        manifest.web_accessible_resources[0].resources.filter((r: string) => r !== 'hook.js');
    }

    if (isChrome) {
      manifest.background = { service_worker: 'background.js' };
      manifest.permissions.push('offscreen');
    } else {
      manifest.background = { scripts: ['background.js'] };
      manifest.browser_specific_settings = {
        gecko: {
          id: 'grandmaster@shahradelahi.github.io',
          strict_min_version: '109.0',
        },
      };
    }

    await promises.writeFile('dist/manifest.json', JSON.stringify(manifest, null, 2));
    console.log(`Build completed for: ${isChrome ? 'CHROME' : 'FIREFOX'}`);
  },
});
