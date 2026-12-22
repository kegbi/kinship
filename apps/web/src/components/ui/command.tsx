/**
 * shadcn/ui `command` (base-nova, cmdk), over the design system's tokens.
 *
 * Only the parts a surface renders are vendored: the root, the list, its
 * groups, and its items. `CommandInput` and `CommandDialog` are left out: the people palette owns its input (it moves
 * between the header and the dialog and keeps the id the flows address), and
 * it composes `Command` inside the Base UI `Dialog` itself.
 */

import * as React from "react";
import {
  CommandGroup as CommandGroupPrimitive,
  CommandItem as CommandItemPrimitive,
  CommandList as CommandListPrimitive,
  CommandRoot as CommandPrimitive,
  useCommandState,
} from "cmdk";
import { cn } from "@/lib/utils";

function Command({
  className,
  ...props
}: React.ComponentProps<typeof CommandPrimitive>) {
  return (
    <CommandPrimitive
      data-slot="command"
      className={cn("grid min-w-0 outline-none", className)}
      {...props}
    />
  );
}

function CommandList({
  className,
  ...props
}: React.ComponentProps<typeof CommandListPrimitive>) {
  return (
    <CommandListPrimitive
      data-slot="command-list"
      className={cn(
        "min-w-0 outline-none",
        className,
      )}
      {...props}
    />
  );
}

/**
 * A titled run of items. cmdk names the group by its heading, which it
 * draws hidden from the accessibility tree and points `aria-labelledby` at.
 */
function CommandGroup({
  className,
  ...props
}: React.ComponentProps<typeof CommandGroupPrimitive>) {
  return (
    <CommandGroupPrimitive
      data-slot="command-group"
      className={cn(
        "min-w-0 **:[[cmdk-group-heading]]:px-3 **:[[cmdk-group-heading]]:pt-3 **:[[cmdk-group-heading]]:pb-1 **:[[cmdk-group-heading]]:text-[.8125rem] **:[[cmdk-group-heading]]:font-semibold **:[[cmdk-group-heading]]:text-muted-foreground",
        className,
      )}
      {...props}
    />
  );
}

function CommandItem({
  className,
  ...props
}: React.ComponentProps<typeof CommandItemPrimitive>) {
  return (
    <CommandItemPrimitive
      data-slot="command-item"
      className={cn(
        "grid min-h-12 min-w-0 cursor-pointer grid-cols-[2.25rem_minmax(0,1fr)_auto] items-center gap-3 rounded-(--radius) px-3 py-1.5 select-none data-[selected=true]:bg-muted",
        className,
      )}
      {...props}
    />
  );
}

export { Command, CommandGroup, CommandItem, CommandList, useCommandState };
