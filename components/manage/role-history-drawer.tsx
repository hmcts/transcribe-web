"use client";

import { type RefObject, useRef } from "react";
import { RoleHistoryTable } from "@/components/manage/role-history-table";
import {
  Sheet,
  SheetBody,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { useAccess } from "@/providers/access";

export interface RoleHistoryPerson {
  id: string;
  name?: string | null;
  email: string;
  /** False for a deactivated account: the drawer then says its roles are kept. */
  isActive?: boolean;
}

export interface RoleHistoryDrawerProps {
  /** The person whose history is shown; `null` keeps the drawer closed. */
  person: RoleHistoryPerson | null;
  /**
   * Where it is opened: "people" is "History · {name}" for one jurisdiction, "accounts" is
   * "Role history · {name}" across every jurisdiction (All accounts, manageother-12).
   */
  scope: "people" | "accounts";
  /** The jurisdiction named on People ("Every saved role change for {name} in {jurisdiction}."). */
  jurisdictionName?: string | null;
  onClose: () => void;
  /**
   * The control to give focus back to: the row's options button (People) or its "Role
   * history" button (All accounts), for when the opener is gone or is not the control to
   * return to. Without it focus goes back to whatever had it when the drawer opened.
   */
  returnFocusRef?: RefObject<HTMLElement | null>;
}

/**
 * One person's role history in a right-hand drawer (kit `Sheet`: focus trapped, Escape
 * closes, focus returns to the opener). The history is whatever the API returns for the
 * caller, a jurisdiction administrator's own jurisdiction, a super administrator's all
 * (DIAAT-406). Not shown without `role_audit.read`.
 */
export function RoleHistoryDrawer({
  person,
  scope,
  jurisdictionName,
  onClose,
  returnFocusRef,
}: RoleHistoryDrawerProps) {
  const { can } = useAccess();
  // Radix gives focus back to its own Trigger, and this drawer has none (it is opened from
  // a row's menu or button), so the opener is remembered as the drawer takes focus.
  const opener = useRef<HTMLElement | null>(null);
  const open = person !== null && can("role_audit.read");
  const name = person ? person.name?.trim() || person.email : "";
  const title =
    scope === "accounts" ? `Role history · ${name}` : `History · ${name}`;
  const intro =
    scope === "accounts"
      ? "Every role given or removed, in every jurisdiction, and by whom."
      : `Every saved role change for ${name}${
          jurisdictionName ? ` in ${jurisdictionName}` : ""
        }.`;

  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <SheetContent
        side="right"
        onOpenAutoFocus={() => {
          opener.current =
            document.activeElement instanceof HTMLElement
              ? document.activeElement
              : null;
        }}
        onCloseAutoFocus={(event) => {
          const target = returnFocusRef?.current ?? opener.current;
          event.preventDefault();
          if (target?.isConnected) target.focus();
        }}
      >
        <SheetHeader>
          <SheetTitle>{title}</SheetTitle>
          <SheetDescription>
            {intro}
            {person?.isActive === false
              ? " This account is deactivated. Its roles are kept."
              : ""}
          </SheetDescription>
        </SheetHeader>
        <SheetBody>
          {person ? (
            <RoleHistoryTable
              key={person.id}
              user={{ id: person.id }}
              caption={`Role history for ${name}`}
              hidePerson
            />
          ) : null}
        </SheetBody>
      </SheetContent>
    </Sheet>
  );
}
