import { globSync } from "node:fs";

export const MUTATION_SOURCES = [
  "app/**/*.{ts,tsx}",
  "components/**/*.{ts,tsx}",
  "hooks/**/*.{ts,tsx}",
  "lib/**/*.{ts,tsx}",
  "providers/**/*.{ts,tsx}",
];

export const MUTATION_SHARDS = {
  lib: ["lib/*.{ts,tsx}"],
  "lib-folders-hooks": ["lib/*/**/*.{ts,tsx}", "hooks/**/*.{ts,tsx}"],
  "components-audio-ui": [
    "components/{audio,ui,editor,meetings-table}/**/*.{ts,tsx}",
  ],
  "components-admin-providers": [
    "components/{admin,access}/**/*.{ts,tsx}",
    "providers/**/*.{ts,tsx}",
  ],
  "components-other": [
    "components/**/*.{ts,tsx}",
    "!components/{audio,ui,editor,meetings-table,admin,access}/**",
  ],
  app: ["app/**/*.{ts,tsx}"],
};

export function matchingFiles(patterns, cwd = process.cwd()) {
  const files = (globs) => new Set(globs.flatMap((glob) => globSync(glob, { cwd })));
  const included = files(patterns.filter((p) => !p.startsWith("!")));
  const excluded = files(patterns.filter((p) => p.startsWith("!")).map((p) => p.slice(1)));
  return [...included].filter((file) => !excluded.has(file)).sort();
}

export function shardsByFile(cwd = process.cwd()) {
  const byFile = new Map(matchingFiles(MUTATION_SOURCES, cwd).map((file) => [file, []]));
  for (const [shard, patterns] of Object.entries(MUTATION_SHARDS)) {
    for (const file of matchingFiles(patterns, cwd)) {
      byFile.get(file)?.push(shard);
    }
  }
  return byFile;
}
