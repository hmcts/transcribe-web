/**
 * Where the template screens live (DIAAT-563, SD-2). Every link to a template page goes
 * through here, so the Manage area can move them under `/manage` by changing one file.
 */

export type TemplateStep = "fields" | "preview" | "publish";

export const templatesHref = () => "/admin/templates";

export const templateHref = (id: string, step: TemplateStep = "fields") =>
  `/admin/templates/${encodeURIComponent(id)}/${step}`;

export const newTemplateHref = () => "/admin/templates/new";

/**
 * The content lists a Legal Text Manager keeps. The live Admin has no deep link to one
 * list, so `listId` is ignored until the Manage area's `/manage/lists/:id` exists.
 */
export const contentListsHref = (_listId?: string) =>
  "/admin?tab=document-content";
