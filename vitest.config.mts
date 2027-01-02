import { defineConfig } from "vitest/config"

// Logic tests for core, engine-client, and the testable parts of the clients and
// the Worker. tests/README.md lists every suite.
//
// The core ships raw .ts (no build step); Vitest transpiles on the fly via
// esbuild, so there's nothing to compile first. Node-environment only: none
// of the core logic touches the DOM.
export default defineConfig({
  resolve: { alias: { "@": new URL("./frontend", import.meta.url).pathname } },
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    // Each suite resets the singleton store in a beforeEach; keep files in
    // separate workers so module-level state never bleeds across suites.
    isolate: true,
    globals: false,
    // Seeded-random and git-spawning suites take a second or two alone and
    // passed the 5s default on a busy machine. A real hang still fails.
    testTimeout: 20_000,
  },
})
