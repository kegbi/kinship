/**
 * The avatar every reader draws a person with (GAP-045), wherever the person
 * is named: the colour, and the private person-file URL of the image when one
 * backs the avatar. It is stated once so a person looks the same in the
 * directory, on a task, in a relationship, and on Today.
 */

import { avatarView, type PersonAvatarRecord } from "../domain/avatar.ts";

export interface PersonAvatarDescriptor {
  readonly color: string;
  readonly imageUrl?: string;
}

export function avatarDescriptor(
  personId: string,
  record: PersonAvatarRecord = {},
): PersonAvatarDescriptor {
  const view = avatarView(personId, record);
  return {
    color: view.color,
    ...(view.fileId
      ? {
        imageUrl: `/api/v1/people/${personId}/files/${view.fileId}/content`,
      }
      : {}),
  };
}
