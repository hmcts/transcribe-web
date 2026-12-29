import type { Metadata } from "next";

// DIAAT-565a, D26 (shell-20-signed-out). Where sign-out lands once `SIGNED_OUT_PAGE=true`
// (app/auth/logout/route.ts). It works with no session and calls no API: it sits inside
// the public shell (components/layout/public-shell.tsx), which has the skip link, header,
// the one `main` and the footer, so none is added here.
// The title reads "You’ve signed out – BenchNotes" (title template in app/layout.tsx).
export const metadata: Metadata = {
  title: "You’ve signed out",
  robots: { index: false, follow: false },
};

// A plain `<a>`, not next/link: `/auth/login` is a route handler and wants a full page load.
const SIGN_IN_AGAIN = "/auth/login?returnTo=%2F";

/**
 * The signed-out page (P:4788-4791). `bn` is on this wrapper, as on the picker, so the
 * redesign tokens exist whatever the shell flag says (nothing else on this page is flagged).
 */
export default function SignedOutPage() {
  return (
    <div
      className="bn grid min-h-[60vh] place-items-center px-5 py-10 text-[color:var(--bn-text)]"
      style={{
        background:
          "radial-gradient(1200px 600px at 50% -10%, var(--bn-accent-soft), transparent 70%)",
      }}
    >
      <div className="w-[min(560px,100%)]">
        <h1 className="text-[30px] font-semibold leading-tight">
          You’ve signed out
        </h1>
        {/*
          TODO(owner): "Your work is saved." is left out until an owner confirms it is true
          after sign-out (D39). Add it here, ahead of the shared-computer line, once confirmed.
        */}
        <p className="mt-2.5 mb-6 text-[15.5px] text-[color:var(--bn-text-2)]">
          If you’re on a shared computer, close the browser too.
        </p>
        <a
          href={SIGN_IN_AGAIN}
          className="inline-flex min-h-11 items-center justify-center rounded-[var(--bn-r)] bg-[color:var(--bn-accent)] px-6 text-base font-medium text-white hover:bg-[color:var(--bn-accent-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[color:var(--bn-focus)]"
        >
          Sign in again
        </a>
        <p className="mt-[18px] text-sm text-[color:var(--bn-text-2)]">
          You’ll sign in with your Microsoft work account.
        </p>
      </div>
    </div>
  );
}
