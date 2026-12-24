import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// The access forms and Your details use the kit's error summary, field and confirm, and the
// shared page-title hook, not copies of them (DIAAT-550a, AC-X7, AC-X13). Read from source so
// a local copy cannot come back unseen.
const ROOT = path.resolve(__dirname, "../..");
const read = (file: string) => readFileSync(path.join(ROOT, file), "utf8");

describe("access and Your details adopt the kit", () => {
  it("has no local copy of the error summary or the field error", () => {
    expect(
      existsSync(path.join(ROOT, "components/access/error-summary.tsx"))
    ).toBe(false);
    for (const file of [
      "components/access/access-requests.tsx",
      "components/access/leave-jurisdiction.tsx",
      "app/your-details/page.tsx",
      "components/account/preferred-name-form.tsx",
    ]) {
      expect(read(file), file).not.toContain("access/error-summary");
    }
  });

  it("asking for access uses the kit's summary, field and useFieldErrors", () => {
    const source = read("components/access/access-requests.tsx");
    expect(source).toContain('from "@/components/ui/error-summary"');
    expect(source).toContain('from "@/components/ui/field"');
    expect(source).toContain('from "@/hooks/use-field-errors"');
  });

  it("leaving a jurisdiction confirms with the kit's ConfirmDialog, not its own alert dialog", () => {
    const source = read("components/access/leave-jurisdiction.tsx");
    expect(source).toContain('from "@/components/ui/confirm-dialog"');
    expect(source).not.toContain("alert-dialog");
  });

  it("Your details uses the kit summary and hooks/use-page-title, not its own", () => {
    const source = read("app/your-details/page.tsx");
    expect(source).toContain('from "@/components/ui/error-summary"');
    expect(source).toContain('from "@/hooks/use-page-title"');
    expect(source).not.toMatch(/function usePageTitle/);
    expect(source).not.toContain("document.title");
  });
});
