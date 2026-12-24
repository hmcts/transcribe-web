import { Badge } from "@/components/ui/badge";
import {
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  type Assignment,
  jurisdictionsOf,
  roleLabel,
} from "@/lib/access/types";

/** One badge per role. The border and the words carry the meaning, not a colour (AC-X11). */
function RoleBadges({ roles }: { roles: string[] }) {
  return (
    <ul className="flex flex-wrap gap-1.5">
      {roles.map((role) => (
        <li key={role}>
          <Badge variant="outline" className="text-sm font-medium">
            {roleLabel(role)}
          </Badge>
        </li>
      ))}
    </ul>
  );
}

/**
 * The roles the user holds, by jurisdiction (prototype `views.account`). Roles that belong
 * to no jurisdiction are their own "Service-wide" row, not folded into one (D1).
 */
export function RolesTable({ assignments }: { assignments: Assignment[] }) {
  const jurisdictions = jurisdictionsOf(assignments);
  const global = assignments.filter((a) => a.jurisdiction === null);
  return (
    // A region the keyboard can reach, so the table scrolls on its own at 320 px (AC-X10).
    <section
      aria-label="Your roles by jurisdiction"
      tabIndex={0}
      className="overflow-x-auto rounded-lg border bg-card text-card-foreground shadow-sm"
    >
      <table className="w-full text-sm">
        <caption className="sr-only">Your roles</caption>
        <TableHeader>
          <TableRow>
            <TableHead scope="col">Jurisdiction</TableHead>
            <TableHead scope="col">Roles</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {jurisdictions.map((jurisdiction) => (
            <TableRow key={jurisdiction.code}>
              <th scope="row" className="p-4 text-left align-top font-medium">
                <span className="flex items-center gap-2">
                  <span
                    aria-hidden="true"
                    className="rounded border px-1.5 py-0.5 font-mono text-xs"
                  >
                    {jurisdiction.code}
                  </span>
                  {jurisdiction.name}
                </span>
              </th>
              <TableCell className="p-4">
                <RoleBadges
                  roles={assignments
                    .filter((a) => a.jurisdiction?.code === jurisdiction.code)
                    .map((a) => a.role)}
                />
              </TableCell>
            </TableRow>
          ))}
          {jurisdictions.length === 0 && (
            <TableRow>
              <TableCell colSpan={2} className="p-4 text-muted-foreground">
                You don’t have a role in any jurisdiction yet.
              </TableCell>
            </TableRow>
          )}
          {global.length > 0 && (
            <TableRow>
              <th scope="row" className="p-4 text-left align-top font-medium">
                Service-wide
              </th>
              <TableCell className="p-4">
                <RoleBadges roles={global.map((a) => a.role)} />
              </TableCell>
            </TableRow>
          )}
        </TableBody>
      </table>
    </section>
  );
}
