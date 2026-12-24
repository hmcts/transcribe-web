"use client";

import { usePathname } from "next/navigation";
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
import { ChooseContext } from "@/components/access/choose-context";
import { ChooseJurisdiction } from "@/components/access/choose-jurisdiction";
import { ContextChangedBanner } from "@/components/access/context-changed-banner";
import { Deactivated } from "@/components/access/deactivated";
import { DevLoginScreen } from "@/components/access/dev-login-screen";
import { NoAccess } from "@/components/access/no-access";
import { CouldNotLoad } from "@/components/states/could-not-load";
import { LoadingState } from "@/components/states/loading";
import { PreContextScreen } from "@/components/states/pre-context-screen";
import { SigningIn as SigningInState } from "@/components/states/signing-in";
import { useStatusAfterMount } from "@/hooks/use-status-after-mount";
import {
  AccessApiError,
  fetchMe,
  postContext,
  postLeaveJurisdiction,
  postRefreshSession,
} from "@/lib/access/api";
import { accessValueFor } from "@/lib/access/permissions";
import {
  CONTEXT_CHANGED,
  CONTEXT_REQUIRED,
  SESSION_ENDED,
  USER_DEACTIVATED,
  watchRefusals,
} from "@/lib/access/refusals";
import { landingAfterSwitch } from "@/lib/access/routes";
import {
  isSessionEndHandled,
  isSessionEstablished,
  markSessionEstablished,
} from "@/lib/access/session-state";
import {
  type Assignment,
  contextOf,
  type MeResponse,
  type Permission,
  sameContext,
} from "@/lib/access/types";
import { announce } from "@/lib/announce";
import { isDevLoginMode } from "@/lib/dev-login-mode";
import { isLocalDevelopment } from "@/lib/environment";
import { usePreContextFlags } from "@/lib/flags/pre-context-flags";
import { setUnionRoles, UNION_ROLES_FLAG } from "@/lib/flags/union-roles";
import { getTabContext, setTabContext } from "@/lib/jurisdiction-session";
import {
  JurisdictionSwitchError,
  prepareForJurisdictionSwitch,
  reloadAt,
} from "@/lib/jurisdiction-switch";
import { isNoContextPage } from "@/lib/public-pages";

/**
 * Who the user is and what they may do (DIAAT-373), loaded from
 * `GET /api/me/permissions` before anything else.
 *
 * The UI is driven only by the permissions the API returns: components ask
 * `can("dictation.use")`, never which role the user holds. Children render once
 * the user is in a working context. Until then the user sees the screen for
 * their state: choose where and as what, no access yet (with the access request
 * form), or, in local development, the persona picker. Pages that are not about
 * anyone's material (privacy, cookies, support) render without one.
 */

export type AccessStatus =
  | "loading"
  | "failed"
  | "unauthenticated"
  | "deactivated"
  | "ready"
  | "choose"
  | "no_access";

export interface AccessValue {
  status: AccessStatus;
  me: MeResponse | null;
  /** Whether the active context grants `permission`. False until loaded. */
  can: (permission: Permission) => boolean;
  active: Assignment | null;
  assignments: Assignment[];
  /** Another tab switched context (or the role was removed) since this tab loaded. */
  stale: boolean;
  /**
   * The session ended while this tab was open (the API answered 401 after `me` had loaded:
   * signed out in another tab, expired). Nothing this tab does is saved. Cleared when the tab
   * is visible again and the session works (DIAAT-565a).
   */
  sessionEnded: boolean;
  /** Fetch `me` again and use it, without reloading the page. */
  refresh: () => Promise<MeResponse | null>;
  /** Mint a fresh token now (for instance after a request is decided), then use `me`. */
  checkAgain: () => Promise<MeResponse | null>;
  /**
   * Work as `target` from now on, for the whole session. Saves this tab's work
   * first, then reloads the tab in the new context (or on the home page if the
   * page is not allowed there). Rejects with the step that stopped it
   * (JurisdictionSwitchError), leaving the tab as it was.
   */
  switchContext: (target: Assignment) => Promise<void>;
  /** Leave `code`: drops the user's roles there. Same saving and reloading. */
  leaveJurisdiction: (code: string) => Promise<void>;
}

const cannot = () => false;

export const NEUTRAL_ACCESS: AccessValue = {
  status: "loading",
  me: null,
  can: cannot,
  active: null,
  assignments: [],
  stale: false,
  sessionEnded: false,
  refresh: async () => null,
  checkAgain: async () => null,
  switchContext: async () => undefined,
  leaveJurisdiction: async () => undefined,
};

const AccessContext = createContext<AccessValue>(NEUTRAL_ACCESS);

type LoadState =
  | { kind: "loading" }
  | { kind: "failed" }
  | { kind: "unauthenticated" }
  | { kind: "deactivated" }
  | { kind: "loaded"; me: MeResponse };

export function AccessProvider({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [state, setState] = useState<LoadState>({ kind: "loading" });
  const [stale, setStale] = useState(false);
  const [sessionEnded, setSessionEnded] = useState(false);
  const meRef = useRef<MeResponse | null>(null);

  /** Adopt `me`: this tab now works in the context the session is in. */
  const adopt = useCallback((me: MeResponse) => {
    meRef.current = me;
    // From now on a 401 is the session ending under a tab with work in it, not a visitor
    // who has not signed in (lib/access/session-state.ts).
    markSessionEstablished();
    setTabContext(contextOf(me.active));
    setState({ kind: "loaded", me });
  }, []);

  const load = useCallback(async (): Promise<MeResponse | null> => {
    // Asking who this is must not name a context: the answer is what this tab
    // adopts, and a stale one from an earlier page load would only be refused.
    setTabContext(null);
    try {
      const me = await fetchMe();
      adopt(me);
      return me;
    } catch (error) {
      if (error instanceof AccessApiError && error.status === 401) {
        setState({ kind: "unauthenticated" });
      } else if (
        error instanceof AccessApiError &&
        error.code === USER_DEACTIVATED
      ) {
        setState({ kind: "deactivated" });
      } else {
        setState({ kind: "failed" });
      }
      return null;
    }
  }, [adopt]);

  useEffect(() => {
    void load();
  }, [load]);

  const refresh = useCallback(async () => {
    try {
      const me = await fetchMe();
      adopt(me);
      return me;
    } catch (error) {
      if (error instanceof AccessApiError && error.code === USER_DEACTIVATED) {
        setState({ kind: "deactivated" });
      }
      return null;
    }
  }, [adopt]);

  // Refusals that are about who the user is, from any call in the tab (the
  // API's own codes: lib/access/refusals.ts).
  const lastRefreshRef = useRef(0);
  // A refresh finishing after a switch would store the context the switch left.
  const switchingRef = useRef(false);
  useEffect(
    () =>
      watchRefusals((code) => {
        if (code === CONTEXT_CHANGED) {
          // Another tab switched context: this tab's page state is stale.
          setStale(true);
        } else if (code === SESSION_ENDED) {
          // Before `me` has loaded a 401 is a visitor to sign in (the client redirects, or
          // `load` shows the signing-in screen): only a tab that was signed in has a banner.
          // With redesign_shell off nothing shows it, so the state (and the return probe it
          // starts) must not exist: a flag-off 401 from a client that does not redirect
          // changes nothing here.
          if (isSessionEstablished() && isSessionEndHandled())
            setSessionEnded(true);
        } else if (code === USER_DEACTIVATED) {
          setState({ kind: "deactivated" });
        } else if (code === CONTEXT_REQUIRED) {
          // The session has no context but this tab thinks it has (a role was
          // removed at a re-mint): ask who the user is now and show that
          // screen (choose, or no access). Not more than once in a few
          // seconds, and not when this tab already knows it has none.
          const now = Date.now();
          if (meRef.current?.active && now - lastRefreshRef.current > 3000) {
            lastRefreshRef.current = now;
            void refresh();
          }
        }
      }),
    [refresh]
  );

  // The tab was signed out while it was open: when it is visible or focused again (the person went
  // to sign in in the new tab and came back), ask who this is. If the session works, the banner goes.
  // It never adopts a different context silently: this page's state belongs to the context it
  // loaded in, so a tab that finds a different user or context is told it is out of date.
  const probingRef = useRef(false);
  useEffect(() => {
    if (!sessionEnded) return;
    const probe = async () => {
      if (document.visibilityState !== "visible" || probingRef.current) return;
      probingRef.current = true;
      try {
        const me = await fetchMe();
        const before = meRef.current;
        setSessionEnded(false);
        if (
          before &&
          before.user.id === me.user.id &&
          sameContext(getTabContext(), contextOf(me.active))
        ) {
          adopt(me);
          announce("You’re signed in again. You can carry on.");
        } else {
          setStale(true);
        }
      } catch {
        // Still signed out (or offline): the banner stays.
      } finally {
        probingRef.current = false;
      }
    };
    document.addEventListener("visibilitychange", probe);
    // The person may have signed in again in a window beside this one, so this tab never hid.
    window.addEventListener("focus", probe);
    return () => {
      document.removeEventListener("visibilitychange", probe);
      window.removeEventListener("focus", probe);
    };
  }, [sessionEnded, adopt]);

  const checkAgain = useCallback(async () => {
    if (switchingRef.current) return meRef.current;
    try {
      const me = await postRefreshSession();
      adopt(me);
      return me;
    } catch {
      return null;
    }
  }, [adopt]);

  const reloadAfter = useCallback((me: MeResponse) => {
    const granted = new Set(me.permissions);
    // The first choice of a context, on a link (the approval link in an email, say): the page
    // keeps its query, so the intended tab and request are still there. A switch from one context
    // to another drops it: what it names belonged to the context that was left.
    const firstChoice = !meRef.current?.active;
    const target = landingAfterSwitch(
      window.location.pathname,
      (p) => granted.has(p),
      firstChoice ? window.location.search : ""
    );
    // The tab keeps its old context until the document really reloads (the new page adopts the
    // session's: AccessProvider.load). The recorder's "leave this page?" prompt can be cancelled; a
    // tab that had already taken the new context would then autosave its old page's work into it.
    // Left as it is, such a tab is refused by the API (409 context_changed) and asks to reload.
    reloadAt(target);
  }, []);

  /** Save the tab's work, change the session's context with `change`, save any
   * work done meanwhile, then reload. On a failure the tab stays as it was. */
  const changeContext = useCallback(
    async (change: () => Promise<MeResponse>, undo: () => Promise<unknown>) => {
      switchingRef.current = true;
      try {
        try {
          await prepareForJurisdictionSwitch();
        } catch (error) {
          throw error instanceof JurisdictionSwitchError
            ? error
            : new JurisdictionSwitchError("save", { cause: error });
        }
        let me: MeResponse;
        try {
          me = await change();
        } catch (error) {
          throw new JurisdictionSwitchError("switch", { cause: error });
        }
        // Again, just before leaving: anything said or typed meanwhile.
        try {
          await prepareForJurisdictionSwitch();
        } catch (error) {
          // The tab stays, so the session goes back too: new tabs must not work
          // in the other context.
          await undo().catch(() => undefined);
          throw error instanceof JurisdictionSwitchError
            ? error
            : new JurisdictionSwitchError("save", { cause: error });
        }
        reloadAfter(me);
      } catch (error) {
        switchingRef.current = false;
        throw error;
      }
    },
    [reloadAfter]
  );

  const switchContext = useCallback(
    async (target: Assignment) => {
      const here = getTabContext();
      const wanted = contextOf(target);
      if (!wanted) return;
      await changeContext(
        () => postContext(wanted),
        async () => {
          if (here) await postContext(here);
        }
      );
    },
    [changeContext]
  );

  const leaveJurisdiction = useCallback(
    async (code: string) => {
      // Leaving cannot be undone from here: there is nothing to put back.
      await changeContext(
        () => postLeaveJurisdiction(code),
        async () => undefined
      );
    },
    [changeContext]
  );

  const me = state.kind === "loaded" ? state.me : null;
  const value = useMemo<AccessValue>(
    () => ({
      ...accessValueFor(me),
      status: state.kind === "loaded" ? state.me.status : state.kind,
      me,
      stale,
      sessionEnded,
      refresh,
      checkAgain,
      switchContext,
      leaveJurisdiction,
    }),
    [
      state,
      me,
      stale,
      sessionEnded,
      refresh,
      checkAgain,
      switchContext,
      leaveJurisdiction,
    ]
  );

  let content: React.ReactNode;
  if (state.kind === "loaded" && state.me.status === "ready") {
    content = children;
  } else if (isNoContextPage(pathname)) {
    // Pages a user with no working context (no role, or not yet chosen) may
    // read, in the normal layout rather than the choose or no-access screen
    // (lib/public-pages.ts).
    content = children;
  } else if (state.kind === "loading") {
    content = (
      <PreContextScreen signedIn={false}>
        {(redesign) => (redesign ? <LoadingState /> : <Loading />)}
      </PreContextScreen>
    );
  } else if (state.kind === "deactivated") {
    content = (
      <PreContextScreen signedIn>
        {(redesign) => <Deactivated redesign={redesign} />}
      </PreContextScreen>
    );
  } else if (state.kind === "failed") {
    // Not known to be signed in: the flag is the deploy default.
    content = (
      <PreContextScreen signedIn={false}>
        {(redesign) =>
          redesign ? (
            <CouldNotLoad onRetry={() => void load()} />
          ) : (
            <LoadFailed onRetry={() => void load()} />
          )
        }
      </PreContextScreen>
    );
  } else if (state.kind === "unauthenticated") {
    content = (
      <PreContextScreen signedIn={false}>
        {(redesign) =>
          isDevLoginMode() ? (
            <DevLoginScreen />
          ) : redesign ? (
            <SigningInState
              local={isLocalDevelopment()}
              onRetry={() => void load()}
            />
          ) : (
            <SigningIn
              local={isLocalDevelopment()}
              onRetry={() => void load()}
            />
          )
        }
      </PreContextScreen>
    );
  } else if (state.me.status === "choose") {
    content = (
      <PreContextScreen signedIn>
        {() => (
          <ChooseWhere
            assignments={state.me.assignments}
            onChoose={switchContext}
          />
        )}
      </PreContextScreen>
    );
  } else {
    content = (
      <PreContextScreen signedIn>
        {(redesign) => (
          <NoAccess me={state.me} checkAgain={checkAgain} redesign={redesign} />
        )}
      </PreContextScreen>
    );
  }

  return (
    <AccessContext.Provider value={value}>
      {content}
      {/* With the app drawn, the banner stack in the layout (components/states/status-banners.tsx)
          shows this. On a screen drawn before a context (choose, no access, deactivated) there is
          no stack, so the live bar stays. */}
      {stale && content !== children && <ContextChangedBanner />}
    </AccessContext.Provider>
  );
}

/**
 * The first sign-in screen (DIAAT-390): the redesigned picker while `redesign_front_door`
 * is on, the live one otherwise. Its own component so the flags are read (one call, see
 * `usePreContextRedesign`) only for a person who has to choose, and so the choice,
 * `switchContext` with its save-first guard, stays in this provider.
 */
function ChooseWhere({
  assignments,
  onChoose,
}: {
  assignments: Assignment[];
  onChoose: (assignment: Assignment) => Promise<void>;
}) {
  // One read of the flags for both: the screen, and whether a role is part of the choice
  // (`union_roles`, DIAAT-555), which `postContext` reads from `lib/flags/union-roles.ts`.
  const [redesigned, union] = usePreContextFlags(
    ["redesign_front_door", UNION_ROLES_FLAG],
    true
  );
  useEffect(() => {
    setUnionRoles(union);
  }, [union]);
  if (!redesigned) {
    return <ChooseContext assignments={assignments} onChoose={onChoose} />;
  }
  return (
    <ChooseJurisdiction
      assignments={assignments}
      onChoose={onChoose}
      union={union}
    />
  );
}

// Not `aria-busy`: that on a live region, or on an ancestor of one, holds its announcements back.
// The status is on the page empty and given its words after mount (WCAG 4.1.3).
function Loading() {
  const said = useStatusAfterMount("Loading your access...");
  return (
    <div className="flex min-h-[60vh] items-center justify-center">
      <p role="status" className="text-muted-foreground">
        {said}
      </p>
    </div>
  );
}

function LoadFailed({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="mx-auto flex min-h-[60vh] max-w-xl flex-col items-center justify-center gap-4 px-4 text-center">
      <h1 className="text-2xl font-semibold">BenchNotes could not load</h1>
      <p className="text-muted-foreground">
        Check your connection, then try again.
      </p>
      <button
        type="button"
        className="rounded-md border px-4 py-2"
        onClick={onRetry}
      >
        Try again
      </button>
    </div>
  );
}

function SigningIn({
  local,
  onRetry,
}: {
  local: boolean;
  onRetry: () => void;
}) {
  if (!local) {
    // The shared client has already sent the browser to the sign-in page.
    return (
      <div className="flex min-h-[60vh] items-center justify-center">
        <p role="status" className="text-muted-foreground">
          Signing you in...
        </p>
      </div>
    );
  }
  return (
    <div className="mx-auto flex min-h-[60vh] max-w-xl flex-col items-center justify-center gap-4 px-4 text-center">
      <h1 className="text-2xl font-semibold">You are not signed in</h1>
      <p className="text-muted-foreground">
        The API did not accept this browser. Check that it is running.
      </p>
      <button
        type="button"
        className="rounded-md border px-4 py-2"
        onClick={onRetry}
      >
        Try again
      </button>
    </div>
  );
}

/** Everything about the user's access and permissions. */
export function useAccess(): AccessValue {
  return useContext(AccessContext);
}

/** `can("dictation.use")`: whether the active context grants it. */
export function usePermissions(): Pick<AccessValue, "can"> {
  return { can: useContext(AccessContext).can };
}
