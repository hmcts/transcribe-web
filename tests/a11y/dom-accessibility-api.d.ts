// dom-accessibility-api ships types, but under this repo's module resolution
// they are not found through its package.json "exports" (TS7016). It is a
// transitive dependency of @testing-library/dom: only what structure.ts uses.
declare module "dom-accessibility-api" {
  export function computeAccessibleName(
    root: Element,
    options?: Record<string, unknown>
  ): string;
}
