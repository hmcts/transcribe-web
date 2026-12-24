// DIAAT-556: `/hearing/<id>` has no content. The workspace layout sees that no tab is named and
// sends the visitor to the hearing's default tab (it depends on the loaded hearing, so it is
// chosen in the browser, with `router.replace`).
export default function Page() {
  return null;
}
