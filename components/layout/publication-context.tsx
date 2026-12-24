"use client";

import { createContext, useContext } from "react";

/**
 * What the server knows about which pages may be linked, for client
 * components that cannot read it themselves: `process.env` is not readable in
 * the browser, and the values are read per request (lib/content/publication.ts).
 * The root layout provides it; a footer reads it. Defaults to nothing visible.
 */
export type PublicationValue = {
  /** The accessibility statement may be linked from the footer (D16). */
  accessibilityVisible: boolean;
};

const PublicationContext = createContext<PublicationValue>({
  accessibilityVisible: false,
});

export function PublicationProvider({
  accessibilityVisible,
  children,
}: PublicationValue & { children: React.ReactNode }) {
  return (
    <PublicationContext.Provider value={{ accessibilityVisible }}>
      {children}
    </PublicationContext.Provider>
  );
}

export function usePublication(): PublicationValue {
  return useContext(PublicationContext);
}
