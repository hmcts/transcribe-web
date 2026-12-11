"use client";

import { ArrowLeft, Loader2 } from "lucide-react";
import Link from "next/link";
import { PreferredNameForm } from "@/components/account/preferred-name-form";
import { Button } from "@/components/ui/button";
import { judgeDisplayName } from "@/lib/judge-name";
import { useUserSettings } from "@/providers/user-settings";

/** Your details: how the judge's name appears on hearing documents. */
export default function YourDetailsPage() {
  const { user, loading } = useUserSettings();

  return (
    <main id="main-content" className="container mx-auto max-w-2xl space-y-6 px-4 pt-8 sm:px-6">
      <Button variant="link" asChild className="h-auto p-0">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 text-sm text-muted-foreground no-underline hover:text-foreground"
        >
          <ArrowLeft className="size-4" aria-hidden />
          Back to home
        </Link>
      </Button>
      <h1 className="text-3xl font-bold tracking-tight">Your details</h1>
      {user ? (
        <PreferredNameForm
          // Started again for another user (another tab signed in as someone else).
          key={user.id ?? user.email}
          initial={judgeDisplayName(user)}
          submitLabel="Save"
        />
      ) : !loading ? (
        <p role="alert" className="text-destructive">
          Your details could not be loaded. Reload the page to try again.
        </p>
      ) : (
        <div className="flex justify-center py-8" role="status">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" aria-hidden />
          <span className="sr-only">Loading your details</span>
        </div>
      )}
    </main>
  );
}
