/**
 * shadcn/ui `popover` (base-nova, Base UI) on the same paper as a menu
 * (GAP-053). Base UI owns what a popover must do: it opens from its trigger,
 * closes on Escape or a click outside, moves focus into the popup and back
 * to the trigger, and names the popup by its title.
 */

import { Popover as PopoverPrimitive } from "@base-ui/react/popover";
import { cn } from "@/lib/utils";

function Popover({ ...props }: PopoverPrimitive.Root.Props) {
  return <PopoverPrimitive.Root data-slot="popover" {...props} />;
}

function PopoverTrigger({ ...props }: PopoverPrimitive.Trigger.Props) {
  return <PopoverPrimitive.Trigger data-slot="popover-trigger" {...props} />;
}

function PopoverContent({
  align = "end",
  className,
  children,
  sideOffset = 8,
  ...props
}: PopoverPrimitive.Popup.Props & {
  readonly align?: PopoverPrimitive.Positioner.Props["align"];
  readonly className?: string;
  readonly sideOffset?: number;
}) {
  return (
    <PopoverPrimitive.Portal>
      <PopoverPrimitive.Positioner
        align={align}
        className="isolate z-50"
        collisionPadding={12}
        sideOffset={sideOffset}
      >
        <PopoverPrimitive.Popup
          data-slot="popover-content"
          className={cn("menu", className)}
          {...props}
        >
          {children}
        </PopoverPrimitive.Popup>
      </PopoverPrimitive.Positioner>
    </PopoverPrimitive.Portal>
  );
}

function PopoverTitle({ ...props }: PopoverPrimitive.Title.Props) {
  return <PopoverPrimitive.Title data-slot="popover-title" {...props} />;
}

export { Popover, PopoverContent, PopoverTitle, PopoverTrigger };
