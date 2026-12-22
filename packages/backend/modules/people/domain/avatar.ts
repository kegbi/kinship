/**
 * How a person is drawn when a list or their page shows them (GAP-045).
 *
 * A person's avatar is one of two things: an uploaded image the `files`
 * module keeps, or their initials on a colour. The colour is always one of a
 * fixed palette. A person with a stored colour — a Monica import carries
 * `default_avatar_color` into `person_avatars.background_color` — is drawn in
 * the palette colour nearest to it by hue, and the stored value is left as it
 * is. Everybody else gets one picked from their identifier, so a person's
 * colour never changes between reads.
 *
 * The initials themselves are not decided here. They follow the name the
 * member reads, in the member's own name order, so the web app derives them
 * from the name it already shows rather than from a copy the server froze.
 *
 * Every palette colour keeps white text above the 4.5:1 contrast floor, so no
 * colour here can make initials, or a name set on it, unreadable.
 */

/** Where a person's avatar comes from, as `person_avatars.source` says. */
export type AvatarSource =
  | "default"
  | "external"
  | "file"
  | "generated"
  | "gravatar";

/** The eight colours a person can be drawn in. */
export const AVATAR_PALETTE = [
  "#7b3f74", // plum
  "#a63f2b", // brick
  "#8a5a00", // ochre
  "#4f6b1d", // moss
  "#1f6b4e", // pine
  "#0f6a78", // lagoon
  "#2f56b0", // cobalt
  "#5c4a9e", // grape
] as const;

const HEX_COLOR = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;

/** Whether a stored value is a colour at all. */
export function isAvatarColor(value: string): boolean {
  return HEX_COLOR.test(value);
}

/** A stable, well-spread index for an identifier (32-bit FNV-1a). */
function paletteIndex(personId: string): number {
  let hash = 0x811c9dc5;
  for (const character of personId.toLowerCase()) {
    hash ^= character.charCodeAt(0);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash % AVATAR_PALETTE.length;
}

/** Channels closer together than this (of 255) read as a grey, not a hue. */
const GREY_SPREAD = 16;

/** A hex colour's hue in degrees, or nothing for a grey. */
function hueOf(color: string): number | undefined {
  const digits = color.slice(1);
  const [red, green, blue] = [0, 1, 2].map((channel) =>
    parseInt(
      digits.length === 3
        ? digits[channel]!.repeat(2)
        : digits.slice(channel * 2, channel * 2 + 2),
      16,
    )
  ) as [number, number, number];
  const highest = Math.max(red, green, blue);
  const spread = highest - Math.min(red, green, blue);
  if (spread < GREY_SPREAD) return undefined;
  const sector = highest === red
    ? (green - blue) / spread
    : highest === green
    ? (blue - red) / spread + 2
    : (red - green) / spread + 4;
  return (sector * 60 + 360) % 360;
}

/** How far apart two hues are, the short way round the circle. */
function hueDistance(left: number, right: number): number {
  const apart = Math.abs(left - right);
  return Math.min(apart, 360 - apart);
}

/** The palette colour whose hue is nearest to `hue`. */
function nearestPaletteColor(hue: number): string {
  let nearest: string = AVATAR_PALETTE[0];
  let shortest = Infinity;
  for (const color of AVATAR_PALETTE) {
    const distance = hueDistance(hue, hueOf(color)!);
    if (distance < shortest) [nearest, shortest] = [color, distance];
  }
  return nearest;
}

/**
 * The palette colour a person is drawn in: the one nearest by hue to their
 * stored colour, or, when that is missing, unusable, or a grey, their own.
 */
export function avatarColor(personId: string, stored?: string): string {
  const candidate = stored?.trim() ?? "";
  const hue = isAvatarColor(candidate) ? hueOf(candidate) : undefined;
  return hue === undefined
    ? AVATAR_PALETTE[paletteIndex(personId)]!
    : nearestPaletteColor(hue);
}

/**
 * What a read model knows about a person's avatar: the stored colour, and the
 * file behind the image only when that file is available to be drawn. The
 * person's own page also says whether any avatar image is stored for them,
 * drawn or held for review, since removing the avatar takes it away (REL-080).
 */
export interface PersonAvatarRecord {
  readonly backgroundColor?: string;
  readonly fileId?: string;
  readonly hasStoredImage?: boolean;
}

/** The avatar a reader is given: a colour, and an image when there is one. */
export interface PersonAvatarView {
  readonly color: string;
  readonly fileId?: string;
}

export function avatarView(
  personId: string,
  record: PersonAvatarRecord,
): PersonAvatarView {
  return {
    color: avatarColor(personId, record.backgroundColor),
    ...(record.fileId ? { fileId: record.fileId } : {}),
  };
}
