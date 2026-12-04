import { defineConfig } from 'vite';
import preact from '@preact/preset-vite';
import { existsSync, readFileSync } from 'node:fs';

// Developer Mode session token for self-renewal: read from a local, git-ignored file and
// only baked into TV builds (the browser dev server never gets it).
// Personal defaults (e.g. your server address) live in a local, git-ignored file.
const localConfig = existsSync('.local-config.json') ? JSON.parse(readFileSync('.local-config.json', 'utf8')) : {};

const devToken = (command) =>
  command === 'build' && existsSync('.devmode-token') ? readFileSync('.devmode-token', 'utf8').trim() : '';

// webOS loads apps from file://, where module scripts can be blocked.
// Ship one classic, deferred script instead.
const classicScript = {
  name: 'classic-script',
  apply: 'build',
  enforce: 'post',
  transformIndexHtml(html) {
    return html
      .replace(/<script type="module" crossorigin src="([^"]+)"><\/script>/, '<script defer src="$1"></script>')
      .replace(/ crossorigin/g, '');
  },
};

export default defineConfig(({ command }) => ({
  define: {
    __DEVMODE_TOKEN__: JSON.stringify(devToken(command)),
    __DEFAULT_SERVER__: JSON.stringify(localConfig.defaultServer || ''),
  },
  base: './',
  plugins: [preact(), classicScript],
  server: { port: 5190, strictPort: true },
  build: {
    outDir: 'dist',
    target: 'chrome87', // webOS 22+; this TV runs webOS 25
    cssCodeSplit: false,
    modulePreload: false,
    assetsInlineLimit: 0,
    rollupOptions: { output: { format: 'iife', inlineDynamicImports: true } },
  },
}));
