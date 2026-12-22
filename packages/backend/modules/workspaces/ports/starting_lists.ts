/**
 * Filling a list its workspace keeps no entry in.
 *
 * The settings page and the option reads fill what they list themselves. A
 * read model may not write, so it asks through this port when it found a
 * starting list empty.
 */

import type { StartingList } from "../domain/starting_lists.ts";

export interface StartingLists {
  /**
   * Answers whether the list was empty until now, so that a reader who found
   * it so looks again. Safe to ask of a list that is not empty.
   */
  fill(command: {
    readonly list: StartingList;
    readonly transaction: { readonly opaque: unknown };
    readonly workspaceId: string;
  }): Promise<boolean>;
}
