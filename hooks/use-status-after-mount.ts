"use client";

import { useEffect, useState } from "react";

/**
 * The words for a `role="status"` region that is on the page from the first paint (WCAG 4.1.3).
 * A status inserted with its text already inside is often not announced, so the text is empty
 * on the first render, on the server and when hydrating, and is put in once the region is
 * mounted. Changing `text` later is a change of the region's content, which is announced.
 */
export function useStatusAfterMount(text: string): string {
  const [said, setSaid] = useState("");
  useEffect(() => {
    setSaid(text);
  }, [text]);
  return said;
}
