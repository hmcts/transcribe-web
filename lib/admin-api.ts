import { apiClient } from "@/lib/api-client";

/** A refusal from the API: its message, HTTP status, ``detail.code`` and what it lists
 * as missing (``detail.problems``), when it does. */
export class AdminApiError extends Error {
  constructor(
    message: string,
    readonly status?: number,
    readonly code?: string,
    readonly problems: string[] = []
  ) {
    super(message);
    this.name = "AdminApiError";
  }
}

function failure(response: {
  error: string;
  status?: number;
  code?: string;
}): AdminApiError {
  return new AdminApiError(response.error, response.status, response.code);
}

/**
 * A refusal of the legal wording routes (DIAAT-342) in words the admin can act
 * on, never the raw status. `jurisdiction` names the one being edited, when known.
 */
export function describeLegalWordingError(
  error: unknown,
  jurisdiction = "this jurisdiction",
  fallback = "Something went wrong"
): string {
  if (!(error instanceof AdminApiError)) {
    return error instanceof Error ? error.message : fallback;
  }
  if (error.code === "jurisdiction_not_available") {
    return `You do not belong to ${jurisdiction}, or it is not available to you. Switch to a jurisdiction you work in.`;
  }
  // The API's one refusal for a missing permission (contract amendment A2; it
  // replaced `jurisdiction_admin_required`). Legal wording needs `legal_text.manage`.
  if (error.code === "permission_denied") {
    return `Your role cannot change the legal wording of ${jurisdiction}. Switch to a role that can, or ask a legal text manager.`;
  }
  if (error.code === "jurisdiction_not_in_scope") {
    return `${jurisdiction} is not the jurisdiction you are working in. Switch to it first.`;
  }
  if (error.code === "no_jurisdiction") {
    return "The role you are working as is not tied to one jurisdiction, so there is no legal wording for you to edit here. Switch to a role in a jurisdiction.";
  }
  if (error.code === "context_required") {
    return "Choose where and as what you are working, from the top of the page, before editing legal wording.";
  }
  return error.message || fallback;
}

/** Whether trying again could help: not for a refusal about who or where you are. */
export function isLegalWordingRefusal(error: unknown): boolean {
  return (
    error instanceof AdminApiError &&
    (error.status === 403 || error.status === 409)
  );
}

// ---------------------------------------------------------------------------
// Content lists: the jurisdiction's own lists of wording for its templates (Hearing
// types, Legal frameworks, Documents considered...), each with parts and items. None
// is built in: each jurisdiction makes the lists it needs.
// ---------------------------------------------------------------------------

export type ContentPartKind = "short_text" | "long_text" | "lines";

export interface ContentListPart {
  id: string;
  name: string;
  /** The Word box tag a template prints it in when the box is named after it. */
  tag: string;
  kind: ContentPartKind;
}

export interface ContentListItem {
  id: string;
  title: string;
  /** Part id: its text, or its lines. */
  values: Record<string, string | string[]>;
  /** No longer offered to judges; decisions that chose it still make their document. */
  retired: boolean;
}

export interface ContentList {
  id: string;
  name: string;
  parts: ContentListPart[];
  items: ContentListItem[];
  /** The templates that choose from it, and that print each part (by part id). */
  used_by: string[];
  parts_used_by: Record<string, string[]>;
}

/** A part as sent: a new one has no id yet, and its tag is made from its name. */
export interface ContentPartWrite {
  id?: string;
  name: string;
  tag?: string;
  kind: ContentPartKind;
}

export interface ContentItemWrite {
  title: string;
  values: Record<string, string | string[]>;
  retired: boolean;
}

const LISTS = "/admin/document-content/lists";
const listPath = (id: string) => `${LISTS}/${encodeURIComponent(id)}`;

async function listRequest<T>(
  endpoint: string,
  options?: RequestInit
): Promise<T> {
  const response = await apiClient.request<T>(endpoint, options);
  if (response.error) throw failure({ ...response, error: response.error });
  return response.data as T;
}

/** The jurisdiction's content lists; null from an API from before them. */
export async function fetchContentLists(): Promise<ContentList[] | null> {
  const response = await apiClient.request<{ lists: ContentList[] }>(LISTS, {
    cache: "no-store",
  });
  if (response.status === 404) return null;
  if (response.error) throw failure({ ...response, error: response.error });
  return response.data?.lists ?? [];
}

// ---------------------------------------------------------------------------
// DIAAT-527: the history of the legal wording: who changed it, when, and what each list,
// part and item was before and became. Newest first; nothing is ever removed.
// ---------------------------------------------------------------------------

/** One thing a save changed. ``before``/``after``: text, lines, yes/no, or null for
 * none (added, deleted, or empty). Names are as they were when it was saved. */
export interface LegalTextChange {
  list_id: string;
  list_name: string;
  /** null for a change to the list itself (its name, parts or order). */
  item_id: string | null;
  item_title: string | null;
  change: "added" | "deleted" | "changed";
  /** What changed, in words: "Title", a part's name, "Retired", "Part"... */
  field: string;
  before: string | string[] | boolean | null;
  after: string | string[] | boolean | null;
}

export interface LegalTextSave {
  number: number;
  saved_at: string;
  saved_by: { id: string; email: string; name: string | null } | null;
  changes: LegalTextChange[];
}

export interface LegalTextHistoryPage {
  saves: LegalTextSave[];
  /** Older saves remain: ask again with ``before`` the last save's number. */
  more: boolean;
}

/** A page of the history, newest first: older than save ``before`` if given. Null
 * from an API from before DIAAT-527. */
export async function fetchLegalTextHistory(
  before?: number
): Promise<LegalTextHistoryPage | null> {
  const query = before === undefined ? "" : `?before=${before}`;
  const response = await apiClient.request<LegalTextHistoryPage>(
    `/admin/document-content/history${query}`,
    { cache: "no-store" }
  );
  if (response.status === 404) return null;
  if (response.error) throw failure({ ...response, error: response.error });
  return response.data ?? { saves: [], more: false };
}

export function createContentList(body: {
  name: string;
  parts: ContentPartWrite[];
}): Promise<ContentList> {
  return listRequest(LISTS, { method: "POST", body: JSON.stringify(body) });
}

export function updateContentList(
  id: string,
  body: { name: string; parts: ContentPartWrite[] }
): Promise<ContentList> {
  return listRequest(listPath(id), {
    method: "PUT",
    body: JSON.stringify(body),
  });
}

export function deleteContentList(id: string): Promise<void> {
  return listRequest(listPath(id), { method: "DELETE" });
}

export function createContentItem(
  listId: string,
  body: ContentItemWrite
): Promise<ContentListItem> {
  return listRequest(`${listPath(listId)}/items`, {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export function updateContentItem(
  listId: string,
  itemId: string,
  body: ContentItemWrite
): Promise<ContentListItem> {
  return listRequest(
    `${listPath(listId)}/items/${encodeURIComponent(itemId)}`,
    {
      method: "PUT",
      body: JSON.stringify(body),
    }
  );
}

export function deleteContentItem(
  listId: string,
  itemId: string
): Promise<void> {
  return listRequest(
    `${listPath(listId)}/items/${encodeURIComponent(itemId)}`,
    {
      method: "DELETE",
    }
  );
}

/** The list's items in a new order: the order judges see them in, and documents
 * print them in. */
export function orderContentItems(
  listId: string,
  itemIds: string[]
): Promise<void> {
  return listRequest(`${listPath(listId)}/order`, {
    method: "PUT",
    body: JSON.stringify({ item_ids: itemIds }),
  });
}
