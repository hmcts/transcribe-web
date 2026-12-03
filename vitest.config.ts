import path from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react()],
  test: {
    environment: "jsdom",
    // MERGE NOTE: recording ships Playwright specs under tests/recording/e2e.
    // Its own scripts scoped vitest to tests/unit; the merged script runs the
    // whole tree, so exclude them here instead — vitest cannot run @playwright
    // specs. They run via "yarn test:e2e".
    // .claude/worktrees holds throwaway copies of the whole repo from local
    // agent sessions. They are untracked, so CI never sees them, but locally
    // vitest would otherwise collect every test twice over against stale code.
    exclude: [
      "**/node_modules/**",
      "**/dist/**",
      "**/e2e/**",
      "**/.claude/**",
      // Stryker's sandbox, a copy of the whole repo, stays behind when a run fails.
      "**/.stryker-tmp/**",
      // Run against a deployed app (vitest.deployed.config.ts).
      "tests/deployed/**",
    ],
    globals: true,
    // Both suites arrived with their own setup file; both are needed.
    setupFiles: ["./tests/setup.ts", "./tests/recording/setup.ts"],
    coverage: {
      provider: "v8",
      reportsDirectory: "coverage/unit",
      // lcov is what Sonar reads (sonar-project.properties).
      reporter: ["text", "json", "json-summary", "html", "lcov"],
      include: [
        "app/**/*.{ts,tsx}",
        "components/**/*.{ts,tsx}",
        "hooks/**/*.{ts,tsx}",
        "lib/**/*.{ts,tsx}",
        "providers/**/*.{ts,tsx}",
      ],
      // DIAAT-409: today's floor, raised as tests are added, up to lines: 90.
      thresholds: {
        lines: 84,
        statements: 83,
        branches: 77,
        functions: 81,
      },
    },
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./"),
      // MERGE NOTE: recording's api-client and Next route handlers import
      // "server-only", whose guard throws under Vitest's jsdom environment.
      // Recording's own config aliased it to a no-op mock; dictation's did not,
      // so 18 recording test files failed until this was carried over.
      "server-only": path.resolve(__dirname, "./tests/recording/__mocks__/server-only.ts"),
    },
  },
});
