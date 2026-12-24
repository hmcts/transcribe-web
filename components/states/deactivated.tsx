"use client";

import { StatePanel, StateText } from "@/components/states/state-panel";
import { Button } from "@/components/ui/button";
import { usePageTitle } from "@/hooks/use-page-title";
import { supportContact } from "@/lib/support-contact";

/**
 * Account deactivated (DIAAT-565a, P:4769): the API said 403 `user_deactivated`. Nothing can
 * be done in BenchNotes until an administrator reactivates the account, so the screen says
 * so and gives the one support contact (`supportContact()`, D21). Its shell has Sign out.
 *
 * The prototype's "Your roles are kept" is not said: unverified (D39).
 */
export function AccountDeactivated() {
  usePageTitle("Account deactivated");
  const contact = supportContact();
  return (
    <StatePanel
      title="Your account has been deactivated"
      actions={
        <Button asChild variant="outline">
          {contact.external ? (
            <a href={contact.href} target="_blank" rel="noopener noreferrer">
              Contact the BenchNotes team{" "}
              <span className="sr-only">(opens in a new tab)</span>
            </a>
          ) : (
            <a href={contact.href}>Contact the BenchNotes team</a>
          )}
        </Button>
      }
    >
      <StateText>
        {"You can’t use BenchNotes until an administrator reactivates it."}
      </StateText>
    </StatePanel>
  );
}
