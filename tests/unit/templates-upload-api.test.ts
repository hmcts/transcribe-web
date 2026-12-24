import { beforeEach, describe, expect, it, vi } from "vitest";
import { apiClient } from "@/lib/api-client";
import {
  inspectTemplateFile,
  MAX_TEMPLATE_BYTES,
  TemplateRefusedError,
  uploadTemplate,
} from "@/lib/templates-api";

// DIAAT-563 templates-15: what the Upload page sends.

const request = vi.spyOn(apiClient, "request");
const file = new File(["x"], "Bail decision – v1.docx");

beforeEach(() => {
  request.mockReset();
  request.mockResolvedValue({ data: { id: "t1" }, status: 200 });
});

describe("uploadTemplate", () => {
  it("sends the raw file as octet-stream with its name URL-encoded, and no template headers by default", async () => {
    await uploadTemplate("IAC", file);
    const [endpoint, options] = request.mock.calls[0];
    expect(endpoint).toBe("/admin/jurisdictions/IAC/templates");
    expect(options?.method).toBe("POST");
    expect(options?.body).toBe(file);
    expect(options?.headers).toEqual({
      "Content-Type": "application/octet-stream",
      "X-Upload-Filename": encodeURIComponent(file.name),
    });
  });

  it("sends the name and service as URL-encoded headers, even text that looks like code", async () => {
    await uploadTemplate("IAC", file, undefined, {
      name: "Reasons – select the reason from -- <u>{{Tag}}",
      service: "Protection & appeals",
    });
    const headers = request.mock.calls[0][1]?.headers as Record<string, string>;
    expect(headers["X-Template-Name"]).toBe(
      encodeURIComponent("Reasons – select the reason from -- <u>{{Tag}}")
    );
    expect(headers["X-Template-Name"]).not.toMatch(/[<>{} ]/);
    expect(headers["X-Template-Service"]).toBe(
      encodeURIComponent("Protection & appeals")
    );
  });

  it("leaves out a blank service, and never sends a name with a new file for a template", async () => {
    await uploadTemplate("IAC", file, undefined, { name: "Bail", service: "" });
    expect(
      Object.keys(request.mock.calls[0][1]?.headers as object)
    ).not.toContain("X-Template-Service");

    request.mockClear();
    await uploadTemplate(
      "IAC",
      file,
      { id: "t1", version: "v1" },
      { name: "Bail", service: "Appeals" }
    );
    const [endpoint, options] = request.mock.calls[0];
    expect(endpoint).toBe(
      "/admin/jurisdictions/IAC/templates?replace=t1&version=v1"
    );
    expect(Object.keys(options?.headers as object)).not.toContain(
      "X-Template-Name"
    );
  });
});

describe("inspectTemplateFile", () => {
  it("posts the same raw body to the inspect route", async () => {
    await inspectTemplateFile("IAC", file);
    const [endpoint, options] = request.mock.calls[0];
    expect(endpoint).toBe("/admin/jurisdictions/IAC/templates/inspect");
    expect(options?.method).toBe("POST");
    expect(options?.body).toBe(file);
    expect(options?.headers).toEqual({
      "Content-Type": "application/octet-stream",
      "X-Upload-Filename": encodeURIComponent(file.name),
    });
  });

  it("throws the API's refusal with its status and words", async () => {
    request.mockResolvedValue({
      error: "The file is larger than 2 MB.",
      status: 413,
    });
    const error = await inspectTemplateFile("IAC", file).catch((e) => e);
    expect(error).toBeInstanceOf(TemplateRefusedError);
    expect(error.message).toBe("The file is larger than 2 MB.");
    expect(error.status).toBe(413);
  });
});

it("holds the API's limit of 2 MB", () => {
  expect(MAX_TEMPLATE_BYTES).toBe(2 * 1024 * 1024);
});
