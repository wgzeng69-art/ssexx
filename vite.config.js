import { fileURLToPath } from 'node:url';

export default {
  // Inline small-to-medium imported assets (the hero model) so the single-file build carries them.
  build: { assetsInlineLimit: 100000000 },
  // every `import 'three'` gets the chunky-primitive build (src/core/three-blocky.js)
  resolve: { alias: [{ find: /^three$/, replacement: fileURLToPath(new URL('./src/core/three-blocky.js', import.meta.url)) }] },
};
