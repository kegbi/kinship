/** shadcn/ui `button` (Base UI) in the three kinds `variants.ts` draws. */

import { Button as ButtonPrimitive } from "@base-ui/react/button";
import { type ButtonVariantProps, buttonVariants } from "./variants.ts";

function Button({
  className,
  size = "default",
  variant = "default",
  wrap = false,
  ...props
}: ButtonPrimitive.Props & ButtonVariantProps & { className?: string }) {
  return (
    <ButtonPrimitive
      className={buttonVariants({
        size,
        variant,
        wrap,
        ...(className ? { className } : {}),
      })}
      data-slot="button"
      {...props}
    />
  );
}

export { Button, buttonVariants };
