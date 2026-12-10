"use client";

import { List, Plus } from "lucide-react";
import { useMemo, useState } from "react";

import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";

import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  SidebarSeparator,
} from "@/components/ui/sidebar";

/** What is open in Document Content: one of the jurisdiction's content lists, or a new one. */
export type Selection = {
  category: "content-lists";
  id: string;
  isNew?: boolean;
};

/** A content list of the jurisdiction's, as the sidebar names it. */
export interface SidebarList {
  id: string;
  name: string;
}

/**
 * Document Content's sidebar: the jurisdiction's content lists, and a search of
 * them. Every list is the jurisdiction's own (none is built in): legal frameworks,
 * hearing types or anything else its Legal Text Manager keeps.
 */
export function AppSidebar({
  selection,
  onItemSelect,
  contentLists,
  ...props
}: React.ComponentProps<typeof Sidebar> & {
  selection: Selection | null;
  onItemSelect: (sel: Selection) => void;
  contentLists: SidebarList[];
}) {
  const [searchQuery, setSearchQuery] = useState("");
  const query = searchQuery.trim().toLowerCase();
  const results = useMemo(
    () =>
      query
        ? contentLists.filter((list) => list.name.toLowerCase().includes(query))
        : [],
    [contentLists, query]
  );

  const open = (id: string) => {
    onItemSelect({ category: "content-lists", id });
    setSearchQuery("");
  };

  return (
    <Sidebar collapsible="none" {...props}>
      <SidebarHeader className="p-4">
        <SidebarMenu className="p-2">
          <SidebarMenuItem>
            <span className="font-semibold">Legal Text Management</span>
          </SidebarMenuItem>
        </SidebarMenu>

        <Command
          className="overflow-hidden rounded-lg border bg-background"
          shouldFilter={false}
        >
          <CommandInput
            placeholder="Search legal text..."
            aria-label="Search legal text"
            value={searchQuery}
            onValueChange={setSearchQuery}
          />
          {query && (
            <CommandList className="max-h-56">
              <CommandEmpty>No matching list found.</CommandEmpty>
              {results.length > 0 && (
                <CommandGroup heading="Content lists">
                  {results.map((list) => (
                    <CommandItem
                      key={list.id}
                      value={list.name}
                      onSelect={() => open(list.id)}
                    >
                      {list.name}
                    </CommandItem>
                  ))}
                </CommandGroup>
              )}
            </CommandList>
          )}
        </Command>
      </SidebarHeader>

      <SidebarSeparator className="my-4" />

      <SidebarContent>
        <SidebarGroup>
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton className="font-medium">
                <List className="size-4" />
                Content lists
              </SidebarMenuButton>
              <SidebarMenuSub>
                {contentLists.map((list) => (
                  <SidebarMenuSubItem key={list.id}>
                    <SidebarMenuSubButton
                      asChild
                      isActive={!selection?.isNew && selection?.id === list.id}
                    >
                      <button type="button" onClick={() => open(list.id)}>
                        {list.name}
                      </button>
                    </SidebarMenuSubButton>
                  </SidebarMenuSubItem>
                ))}
                <SidebarMenuSubItem>
                  <SidebarMenuSubButton asChild>
                    <button
                      type="button"
                      onClick={() =>
                        onItemSelect({
                          category: "content-lists",
                          id: `__new_${Date.now()}`,
                          isNew: true,
                        })
                      }
                      className="text-sidebar-foreground/50"
                    >
                      <Plus className="size-3" />
                      Add list
                    </button>
                  </SidebarMenuSubButton>
                </SidebarMenuSubItem>
              </SidebarMenuSub>
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarGroup>
      </SidebarContent>
    </Sidebar>
  );
}
