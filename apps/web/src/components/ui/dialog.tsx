/**
 * shadcn/ui `dialog` (base-nova, Base UI), drawn with `.dialog` of parts.css:
 * a card in the middle of a desktop, a sheet from the bottom of a phone. Base
 * UI keeps the focus inside, closes on Escape or a press outside, and hands
 * the focus back. A dialog closes in words or with the cross beside its title.
 */

import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";
import { closeIcon } from "../../lib/icons.ts";
import { Icon } from "./icon.tsx";
import { buttonVariants } from "./variants.ts";
import { cn } from "@/lib/utils";

function Dialog({ ...props }: DialogPrimitive.Root.Props) {
  return <DialogPrimitive.Root data-slot="dialog" {...props} />;
}

function DialogPortal({ ...props }: DialogPrimitive.Portal.Props) {
  return <DialogPrimitive.Portal data-slot="dialog-portal" {...props} />;
}

function DialogClose({ ...props }: DialogPrimitive.Close.Props) {
  return <DialogPrimitive.Close data-slot="dialog-close" {...props} />;
}

function DialogOverlay({
  className,
  ...props
}: DialogPrimitive.Backdrop.Props & { className?: string }) {
  return (
    <DialogPrimitive.Backdrop
      className={cn("dialog-veil", className)}
      data-slot="dialog-overlay"
      {...props}
    />
  );
}

function DialogContent({
  className,
  children,
  keepMounted = false,
  ...props
}: DialogPrimitive.Popup.Props & {
  className?: string;
  /** Keeps the closed popup in the document, hidden, so opening it draws its
   * content in the same commit. */
  keepMounted?: boolean;
}) {
  return (
    <DialogPortal keepMounted={keepMounted}>
      <DialogOverlay />
      <DialogPrimitive.Popup
        className={cn("dialog", className)}
        data-slot="dialog-content"
        {...props}
      >
        {children}
      </DialogPrimitive.Popup>
    </DialogPortal>
  );
}

function DialogTitle({
  className,
  ...props
}: DialogPrimitive.Title.Props & { className?: string }) {
  return (
    <DialogPrimitive.Title
      className={cn("dialog-title", className)}
      data-slot="dialog-title"
      {...props}
    />
  );
}

/** The first line of a dialog: what it is for, and a cross that closes it. */
function DialogHead(
  props: { readonly closeLabel?: string; readonly title: React.ReactNode },
) {
  return (
    <header className="dialog-head">
      <DialogTitle>{props.title}</DialogTitle>
      <DialogClose
        aria-label={props.closeLabel ?? "Close"}
        className={buttonVariants({ size: "icon", variant: "ghost" })}
      >
        <Icon path={closeIcon} />
      </DialogClose>
    </header>
  );
}

function DialogDescription({
  className,
  ...props
}: DialogPrimitive.Description.Props & { className?: string }) {
  return (
    <DialogPrimitive.Description
      className={cn("quiet", className)}
      data-slot="dialog-description"
      {...props}
    />
  );
}

export {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogHead,
  DialogOverlay,
  DialogPortal,
  DialogTitle,
};
