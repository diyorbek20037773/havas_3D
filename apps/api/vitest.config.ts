import { defineConfig } from 'vitest/config';

// The first test cold-starts Fastify and reads the catalog; on a loaded machine
// (Blender bake, Playwright) that exceeded the 5 s default once in six runs.
export default defineConfig({
  test: { testTimeout: 20_000, hookTimeout: 20_000 },
});
