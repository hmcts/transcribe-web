import { describe, expect, it } from "vitest";
import {
  contentListsHref,
  newTemplateHref,
  templateHref,
  templatesHref,
} from "@/lib/template-routes";

describe("template routes", () => {
  it("points at the Admin pages for now (SD-2)", () => {
    expect(templatesHref()).toBe("/admin/templates");
    expect(newTemplateHref()).toBe("/admin/templates/new");
    expect(templateHref("abc")).toBe("/admin/templates/abc/fields");
    expect(templateHref("abc", "preview")).toBe("/admin/templates/abc/preview");
    expect(templateHref("abc", "publish")).toBe("/admin/templates/abc/publish");
  });

  it("encodes an id so it cannot add a path", () => {
    expect(templateHref("a/b?c")).toBe("/admin/templates/a%2Fb%3Fc/fields");
  });

  it("links to Document Content, with no deep link to one list yet", () => {
    expect(contentListsHref()).toBe("/admin?tab=document-content");
    expect(contentListsHref("list-1")).toBe("/admin?tab=document-content");
  });
});
