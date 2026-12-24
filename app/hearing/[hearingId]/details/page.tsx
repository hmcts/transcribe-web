// DIAAT-556: shows nothing itself. The hearing workspace (app/hearing/[hearingId]/layout.tsx) chooses
// the tab's content from the address, so a tab change never remounts it. This file only makes the
// address a page, so any other address under a hearing is the not-found page.
export default function Page() {
  return null;
}
