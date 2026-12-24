import {
  act,
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import FieldsPage from "@/app/admin/templates/[templateId]/fields/page";
import TemplateLayout from "@/app/admin/templates/[templateId]/layout";
import PreviewPage from "@/app/admin/templates/[templateId]/preview/page";
import PublishPage from "@/app/admin/templates/[templateId]/publish/page";
import TemplatesLayout from "@/app/admin/templates/layout";
import TemplatesIndexPage from "@/app/admin/templates/page";
import { LiveRegions } from "@/components/shell/live-regions";
import { apiClient } from "@/lib/api-client";
import { jurisdictionContextValue } from "@/lib/jurisdiction-context";
import type {
  AdminTemplate,
  AvailableTemplate,
  SharedTemplate,
  TemplateField,
} from "@/lib/templates-api";
import { toastStore } from "@/lib/toast";
import { describeViolations, scanWithAxe } from "../a11y/axe-jsdom";
import { ME } from "../access-helpers";
import { IAC } from "../jurisdiction-helpers";

// DIAAT-547, gate phase-2-manage (AC-X1, AC-X13): the Templates pages with the History drawer and
// each of their dialogs showing, scanned with axe (the wcag2a to wcag22aa tags, in jsdom: see
// tests/a11y/axe-jsdom.ts for what jsdom cannot judge). The browser scan (tests/a11y/routes.ts) loads
// each page at its resting state; a drawer and a dialog are opened here, where a click is possible.
// The pages are the real ones, as Next nests them; only the API is a fake.

vi.mock("@/providers/access", async () =>
  (await import("../access-helpers")).mockAccessModule(
    () => ME.jurisdictionAdministrator
  )
);
vi.mock("@/providers/jurisdiction", () => ({
  useJurisdiction: () => jurisdictionContextValue(IAC, [IAC]),
}));
vi.mock("@/providers/runtime-flags", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/providers/runtime-flags")>()),
  // templates_redesign and template_versioning on: the version notice and Discard show.
  useTemplateVersioning: () => true,
}));
vi.mock("@/hooks/use-templates-redesign", () => ({
  useTemplatesRedesign: () => ({ enabled: true, loaded: true }),
}));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => `/admin/templates/${served.template.id}/${step}`,
  useParams: () => ({ templateId: served.template.id }),
}));
vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...rest
  }: { href: string; children: React.ReactNode } & Record<string, unknown>) => (
    <a href={href} onClick={(event) => event.preventDefault()} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock("@/lib/api-client", () => ({ apiClient: { request: vi.fn() } }));

// Radix (Select, Dialog) uses DOM APIs jsdom does not have.
Element.prototype.scrollIntoView ??= vi.fn();
Element.prototype.hasPointerCapture ??= vi.fn(() => false);
Element.prototype.releasePointerCapture ??= vi.fn();
Element.prototype.setPointerCapture ??= vi.fn();
if (!globalThis.CSS?.escape) {
  vi.stubGlobal("CSS", { escape: (value: string) => value });
}
vi.stubGlobal(
  "ResizeObserver",
  class {
    observe() {
      // No-op for jsdom.
    }
    unobserve() {
      // No-op for jsdom.
    }
    disconnect() {
      // No-op for jsdom.
    }
  }
);

const request = vi.mocked(apiClient.request);

const field = (
  tag: string,
  change: Partial<TemplateField> = {}
): TemplateField => ({
  tag,
  label: tag,
  type: "text",
  required: true,
  options: [],
  source: null,
  ...change,
});
const box = (key: string, count = 1) => ({
  key,
  label: key,
  kind: "text" as const,
  options: [],
  count,
});

const TEMPLATE: AdminTemplate = {
  id: "iac-dr",
  name: "Decision and reasons",
  service: "Protection appeals",
  file_name: "iac-decision-and-reasons-v4.docx",
  stage: "draft",
  sign_off: null,
  boxes: [box("Reference"), box("Judgment")],
  fields: [
    field("Reference", { label: "Case reference" }),
    field("Judgment", {
      label: "Judgment",
      type: "dictated",
      required: false,
    }),
  ],
  problems: [],
  version: "v1",
  version_number: 1,
  shared_as_base: false,
};
const LIVE: AdminTemplate = {
  ...TEMPLATE,
  stage: "live",
  version: "v4",
  version_number: 4,
  sign_off: {
    service_lead: "A. Whitmore (service lead)",
    signed_off_at: "2026-12-02T10:12:00",
  },
};
/** A live template with a version in progress: the notice and Discard version show. */
const REVISING: AdminTemplate = {
  ...LIVE,
  version_number: 5,
  live_version: 4,
  revision_stage: "draft",
};

const FORM: AvailableTemplate = {
  id: "iac-dr",
  name: "Decision and reasons",
  service: null,
  fields: [
    {
      tag: "Reference",
      label: "Case reference",
      type: "text",
      required: true,
      options: [],
    },
  ],
  sections: [{ tag: "Judgment", label: "Judgment" }],
};

const SHARED: SharedTemplate[] = [
  {
    id: "et-base",
    name: "Employment judgment",
    service: "Employment",
    jurisdiction: "ET",
    jurisdiction_name: "Employment Tribunal",
    field_count: 12,
  },
];

const HISTORY = {
  versions: [
    {
      number: 2,
      saved_at: "2026-12-02T10:12:00",
      saved_by: { id: "u1", email: "lead@example.test", name: "A Lead" },
      restored_from: null,
      first: false,
      content_as_now: true,
      changes: [{ setting: "stage", before: "draft", after: "live" }],
    },
    {
      number: 1,
      saved_at: "2026-11-20T13:30:00",
      saved_by: { id: "u1", email: "lead@example.test", name: "A Lead" },
      restored_from: null,
      first: true,
      content_as_now: false,
      changes: [],
    },
  ],
};

let served: { template: AdminTemplate };
let step: "fields" | "preview" | "publish" = "fields";

beforeEach(() => {
  served = { template: TEMPLATE };
  step = "fields";
  request.mockReset();
  request.mockImplementation(
    async (endpoint: string, options?: RequestInit) => {
      const method = options?.method ?? "GET";
      const root = "/admin/jurisdictions/IAC";
      if (endpoint === `${root}/templates` && method === "GET")
        return { data: [served.template] };
      if (endpoint === `${root}/content-lists`) return { data: [] };
      if (endpoint === `${root}/base-templates`) return { data: SHARED };
      if (endpoint === `${root}/templates/iac-dr/history`)
        return { data: HISTORY };
      if (endpoint === `${root}/templates/iac-dr/form`) return { data: FORM };
      if (endpoint === `${root}/templates/iac-dr/preview-blocks`)
        return {
          data: {
            blocks: [
              { kind: "heading", level: 1, text: "Decision and reasons" },
              { kind: "paragraph", text: "Reference: " },
            ],
            dictated_tags: [],
          },
        };
      return { error: `unexpected ${method} ${endpoint}`, status: 500 };
    }
  );
});

afterEach(() => {
  cleanup();
  act(() => toastStore.reset());
});

function open(page: React.ReactNode) {
  render(
    <>
      <LiveRegions />
      {/* The root layout gives every page its main landmark. */}
      <main>
        <TemplatesLayout>{page}</TemplatesLayout>
      </main>
    </>
  );
}

/** One of a template's own pages, as Next nests it, once it has loaded. */
async function openTemplate(
  which: AdminTemplate,
  at: "fields" | "preview" | "publish"
) {
  served.template = which;
  step = at;
  const Page =
    at === "fields" ? FieldsPage : at === "preview" ? PreviewPage : PublishPage;
  open(
    <TemplateLayout>
      <Page />
    </TemplateLayout>
  );
  await screen.findByRole("heading", { level: 1, name: which.name });
}

async function expectNoViolations(what: string) {
  const found = await scanWithAxe(document.body);
  expect(found, `${what}: ${describeViolations(found)}`).toEqual([]);
}

describe("the Templates list", () => {
  it("has no violations at rest, nor with Start from a shared template open", async () => {
    const user = userEvent.setup();
    open(<TemplatesIndexPage />);
    await screen.findByRole("heading", { level: 1, name: "Templates" });
    await expectNoViolations("the list");

    await user.click(
      screen.getByRole("button", { name: /Start from a shared template/ })
    );
    const dialog = await screen.findByRole("dialog", {
      name: "Start from a shared template",
    });
    await within(dialog).findByText("Employment judgment");
    await expectNoViolations("the shared-template dialog");
  });
});

describe("a Draft template's Fields step", () => {
  it("has no violations at rest, nor with the History drawer open", async () => {
    const user = userEvent.setup();
    await openTemplate(TEMPLATE, "fields");
    await expectNoViolations("the Fields step");

    await user.click(screen.getByRole("button", { name: "History" }));
    const drawer = await screen.findByRole("dialog", {
      name: "History · Decision and reasons",
    });
    await within(drawer).findByRole("list", { name: "Versions" });
    await expectNoViolations("the History drawer");
  });

  it("has no violations with the Add a group dialog open", async () => {
    const user = userEvent.setup();
    await openTemplate(TEMPLATE, "fields");
    await user.click(
      screen.getByRole("button", { name: "Add a group of questions" })
    );
    await screen.findByRole("dialog");
    await expectNoViolations("the Add a group dialog");
  });

  it("has no violations with the Delete confirmation open", async () => {
    const user = userEvent.setup();
    await openTemplate(TEMPLATE, "fields");
    await user.click(screen.getByRole("button", { name: /^Delete/ }));
    await screen.findByRole("alertdialog");
    await expectNoViolations("the Delete confirmation");
  });
});

describe("a Live template's pages", () => {
  it("has no violations with the Move it to Draft first dialog open", async () => {
    const user = userEvent.setup();
    await openTemplate(LIVE, "fields");
    await user.click(screen.getByRole("button", { name: /^Delete/ }));
    await screen.findByRole("alertdialog");
    await expectNoViolations("the Delete dialog of a Live template");
  });

  it("has no violations on the Publish step, nor with the move-back question open", async () => {
    const user = userEvent.setup();
    await openTemplate(LIVE, "publish");
    await expectNoViolations("the Publish step");

    await user.click(screen.getByRole("radio", { name: "Test" }));
    await user.click(screen.getByRole("button", { name: /^Save/ }));
    await screen.findByRole("alertdialog");
    await expectNoViolations("the move-back question");
  });

  it("has no violations on the Preview step", async () => {
    await openTemplate(LIVE, "preview");
    // The document it would give a judge has been read and is showing.
    await waitFor(() =>
      expect(
        request.mock.calls.some(([endpoint]) =>
          String(endpoint).endsWith("/preview-blocks")
        )
      ).toBe(true)
    );
    await screen.findByText(/Reference:/);
    await expectNoViolations("the Preview step");
  });
});

describe("a template with a version in progress", () => {
  it("has no violations with the notice showing, nor with Discard version open", async () => {
    const user = userEvent.setup();
    await openTemplate(REVISING, "fields");
    await expectNoViolations("the version notice");

    await user.click(
      screen.getByRole("button", { name: "Discard version 5…" })
    );
    await screen.findByRole("alertdialog");
    await expectNoViolations("the Discard version dialog");
  });
});
