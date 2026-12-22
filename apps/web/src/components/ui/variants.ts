/**
 * The class strings of the parts that Astro templates, islands, and vanilla
 * modules all draw: buttons, skeletons, and portraits (GAP-027). They are
 * written once here, so a static page and the island that replaces it cannot
 * look different.
 *
 * There are three kinds of button. `default` is filled with ink and appears
 * once in a view, for the thing the view is for; `outline` is for everything
 * else; `ghost` has no box, for what stands beside a box or in a row. A
 * `destructive` button is the filled one in red, and only a question that
 * confirms something shows it. A button is as wide as its label.
 */

import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "../../lib/utils.ts";

const button = cva(
  "m-0 inline-flex min-h-(--control) cursor-pointer items-center justify-center gap-2 rounded-(--radius) border border-solid text-center leading-[1.2] font-semibold whitespace-nowrap no-underline disabled:cursor-not-allowed disabled:opacity-50 aria-disabled:cursor-not-allowed aria-disabled:opacity-50",
  {
    variants: {
      variant: {
        default:
          "border-primary bg-primary text-primary-foreground hover:opacity-90",
        outline: "border-(--line-2) bg-card text-foreground hover:bg-muted",
        ghost:
          "border-transparent bg-transparent text-foreground hover:bg-muted",
        destructive:
          "border-destructive bg-destructive text-(--ink-inverse) hover:opacity-90",
      },
      size: {
        default: "px-4",
        // Beside text rather than on its own, where the box must stay slim.
        small: "min-h-8 px-3 text-[.875rem] pointer-coarse:min-h-(--control)",
        icon: "w-(--control) flex-none px-0",
      },
      // A label that may be long, such as a person's name: it wraps inside
      // its container instead of overflowing it.
      wrap: {
        false: "",
        true: "max-w-full whitespace-normal wrap-anywhere",
      },
    },
    compoundVariants: [
      { class: "px-2.5", size: "default", variant: "ghost" },
    ],
    defaultVariants: { size: "default", variant: "default", wrap: false },
  },
);

export type ButtonVariantProps = VariantProps<typeof button>;

/** A button, or a link that looks like one. */
export function buttonVariants(
  props: ButtonVariantProps & { readonly className?: string } = {},
): string {
  const { className, ...variants } = props;
  return cn(button(variants), className);
}

const skeleton = cva("block animate-skeleton rounded-(--radius) bg-muted", {
  variants: {
    shape: {
      line: "h-4 w-full",
      "line-80": "h-4 w-4/5",
      "line-60": "h-4 w-3/5",
      title: "h-8 w-56 max-w-full",
      avatar: "size-9 rounded-full",
    },
  },
  defaultVariants: { shape: "line" },
});

export type SkeletonVariantProps = VariantProps<typeof skeleton>;

/**
 * A loading placeholder. It carries `data-slot="skeleton"` in markup so the
 * modules that replace it can find it.
 */
export function skeletonVariants(
  props: SkeletonVariantProps & { readonly className?: string } = {},
): string {
  const { className, ...variants } = props;
  return cn(skeleton(variants), className);
}

const avatar = cva(
  "relative inline-grid flex-none place-items-center overflow-hidden rounded-full bg-(--person) leading-none font-[650] tracking-[.01em] text-white select-none",
  {
    variants: {
      size: {
        xs: "size-[1.625rem] text-[.625rem]",
        sm: "size-[2.125rem] text-[.75rem]",
        md: "size-9 text-[.8125rem]",
        lg: "size-11 text-[1rem]",
        // The person page's own portrait.
        xl:
          "size-[3.75rem] text-[1.3125rem] min-[701px]:size-[5.25rem] min-[701px]:text-[1.8125rem]",
      },
    },
    defaultVariants: { size: "md" },
  },
);

export type AvatarVariantProps = VariantProps<typeof avatar>;

/**
 * A person's portrait (GAP-045): a circle holding their picture, or their
 * initials on the colour that is theirs.
 */
export function avatarVariants(
  props: AvatarVariantProps & { readonly className?: string } = {},
): string {
  const { className, ...variants } = props;
  return cn(avatar(variants), className);
}

/** The picture inside a portrait, cropped to fill it. */
export const avatarImageVariants =
  "block size-full rounded-[inherit] object-cover";
