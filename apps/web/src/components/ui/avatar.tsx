/**
 * A person's portrait (GAP-045): the one way every screen draws a person.
 *
 * It is Base UI's avatar: the picture is loaded first and shown only once it
 * has loaded, so one that is missing, quarantined, or otherwise refused
 * leaves the initials in place instead of a broken picture. The initials
 * follow the name the member reads, and the colour is the person's own. With
 * a `ring` it also shows how much of the time until the next contact is left.
 * A portrait is decoration beside a name and beside words that say the same as
 * its ring, so it is hidden from assistive technology.
 */

import { Avatar as AvatarPrimitive } from "@base-ui/react/avatar";
import type { CSSProperties } from "react";
import {
  avatarImageVariants,
  type AvatarVariantProps,
  avatarVariants,
} from "./variants.ts";

/** How a person is drawn, as the API describes it. */
export interface AvatarDescriptor {
  readonly color: string;
  readonly imageUrl?: string | undefined;
}

/** The time until the next contact: `left` percent of it, or `late`. */
export interface AvatarRing {
  readonly late: boolean;
  readonly left: number;
}

export interface AvatarProps extends AvatarVariantProps {
  readonly avatar?: AvatarDescriptor | undefined;
  readonly className?: string;
  /** What the portrait shows until, or instead of, the picture. */
  readonly initials: string;
  readonly ring?: AvatarRing | undefined;
}

export function Avatar(
  { avatar, className, initials, ring, size }: AvatarProps,
) {
  const colour = avatar
    ? { "--person": avatar.color } as CSSProperties
    : undefined;
  const portrait = (
    <AvatarPrimitive.Root
      aria-hidden="true"
      className={avatarVariants({ size, ...(className ? { className } : {}) })}
      data-slot="avatar"
      {...(colour && !ring ? { style: colour } : {})}
    >
      {avatar?.imageUrl
        ? (
          <AvatarPrimitive.Image
            alt=""
            className={avatarImageVariants}
            src={avatar.imageUrl}
          />
        )
        : null}
      <AvatarPrimitive.Fallback>{initials}</AvatarPrimitive.Fallback>
    </AvatarPrimitive.Root>
  );
  if (!ring) return portrait;
  return (
    <span
      aria-hidden="true"
      className="avatar-ring"
      style={{ ...colour, "--left": ring.left } as CSSProperties}
      {...(ring.late ? { "data-late": "" } : {})}
    >
      {portrait}
    </span>
  );
}
