// The site's page scripts (src/site/*-page.ts), each built into one file for the
// game-internals site by tools/build-site.mjs. Only our own code goes in.
import { defineConfig } from 'vite';

export default defineConfig({
  build: {
    emptyOutDir: false,
    lib: { entry: { combat: 'src/site/combat-page.ts' }, formats: ['es'], fileName: (_, name) => `${name}.js` },
    minify: true,
    target: 'es2020',
  },
});
