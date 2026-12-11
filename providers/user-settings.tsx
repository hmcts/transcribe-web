"use client";

import type React from "react";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { getCurrentUser, updateCurrentUser } from "@/lib/database";
import { confirmTelemetryAccount } from "@/lib/telemetry-account";
import { telemetryRelay } from "@/lib/telemetry-relay";
import { useAccess } from "@/providers/access";
import type { User } from "@/src/api/generated"; // Adjust if needed

interface UserSettingsContextType {
  user: User | null;
  loading: boolean;
  updateUserSettings: (updates: Partial<User>) => Promise<User | null>;
}

/** Where a tab says it saved the settings, so the user's other tabs use them. */
const SETTINGS_CHANNEL = "benchnotes.user-settings";

function tellOtherTabs(user: User): void {
  if (typeof BroadcastChannel === "undefined") return;
  const channel = new BroadcastChannel(SETTINGS_CHANNEL);
  channel.postMessage({ user });
  channel.close();
}

const UserSettingsContext = createContext<UserSettingsContextType | undefined>(
  undefined
);

export function UserSettingsProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  // DIAAT-373: `/users/me` needs `app.access`. A user who is known not to have it
  // (a system administrator with no roles, or someone with no access yet) has no
  // settings to load, and asking would only be refused with a 403. Until access is
  // known the call is made as before.
  const { me, can } = useAccess();
  const mayLoad = me === null || can("app.access");
  // Each read or save of the settings is numbered: only the latest may set them,
  // so a slow read that ends after a newer one (or after a save) cannot put back
  // what it read.
  const generation = useRef(0);

  useEffect(() => {
    // Load user settings on mount. The same lookup tells the telemetry relay who
    // is signed in (lib/telemetry-relay.ts), numbered with the later lookups below
    // so a slow answer cannot replace a newer one.
    const check = telemetryRelay.startAccountCheck();
    if (!mayLoad) {
      // No lookup to make, so no account to report: the relay is told there is none
      // (it confirms nothing, so its telemetry stays held for an account).
      setUser(null);
      setLoading(false);
      telemetryRelay.finishAccountCheck(check, null);
      return;
    }
    const mine = ++generation.current;
    getCurrentUser()
      .then((u) => {
        if (mine === generation.current) setUser(u);
        telemetryRelay.finishAccountCheck(check, u?.id ? String(u.id) : null);
      })
      .finally(() => setLoading(false));
    return () => {
      generation.current += 1;
    };
  }, [mayLoad]);
  // Shown again: someone else may have signed in from another tab meanwhile. The
  // relay holds its telemetry (installRelayLifecycle) until this says who it is.
  // The settings are read again too: the judge may have changed them in another
  // tab (Your details opens in one from Hearing Details), and the next hearing
  // should use them. Answers already given, and transcript lines already spoken,
  // keep what they have. A read that fails keeps what was loaded.
  useEffect(() => {
    const onShown = () => {
      if (document.visibilityState !== "visible") return;
      const mine = ++generation.current;
      void confirmTelemetryAccount().then((fresh) => {
        if (mayLoad && fresh && mine === generation.current) setUser(fresh);
      });
    };
    document.addEventListener("visibilitychange", onShown);
    return () => {
      document.removeEventListener("visibilitychange", onShown);
      generation.current += 1;
    };
  }, [mayLoad]);

  // A save in another tab of this browser (Your details opens in one, possibly in
  // a window beside this one): use what was saved, for the same user only.
  useEffect(() => {
    if (typeof BroadcastChannel === "undefined") return;
    const channel = new BroadcastChannel(SETTINGS_CHANNEL);
    channel.onmessage = (event: MessageEvent<{ user?: User }>) => {
      const saved = event.data?.user;
      if (!saved?.id) return;
      setUser((current) => {
        if (!current || current.id !== saved.id) return current;
        generation.current += 1;
        return saved;
      });
    };
    return () => channel.close();
  }, []);

  const updateUserSettings = useCallback(async (updates: Partial<User>) => {
    setLoading(true);
    // A read already under way has what was there before this save: not to be used.
    generation.current += 1;
    try {
      const updated = await updateCurrentUser(updates);
      // Not saved: keep the user as they were (null would sign them out of every
      // setting), and say so to the caller.
      if (!updated) throw new Error("Your details could not be saved. Try again.");
      // Saved: what the API now holds. A read started meanwhile may predate it.
      generation.current += 1;
      // Unless someone else was signed in meanwhile: their details stay.
      setUser((current) =>
        current && current.id && updated.id && current.id !== updated.id
          ? current
          : updated
      );
      tellOtherTabs(updated);
      return updated;
    } finally {
      setLoading(false);
    }
  }, []);

  const contextValue = useMemo(
    () => ({
      user,
      loading,
      updateUserSettings,
    }),
    [user, loading, updateUserSettings]
  );

  return (
    <UserSettingsContext.Provider value={contextValue}>
      {children}
    </UserSettingsContext.Provider>
  );
}

export function useUserSettings() {
  const context = useContext(UserSettingsContext);
  if (context === undefined) {
    throw new Error(
      "useUserSettings must be used within a UserSettingsProvider"
    );
  }
  return context;
}
