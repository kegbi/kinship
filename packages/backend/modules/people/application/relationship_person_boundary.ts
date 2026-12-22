import type { Failure } from "../../../shared-kernel/result.ts";
import type { PeopleActor, PeopleTransaction } from "../ports/context.ts";
import type { PersonAvatarDescriptor } from "./avatar_descriptor.ts";

export type RelationshipPersonInspection =
  | Failure<"not-found", "archived">
  | { readonly status: "ready" };

export interface RelationshipPersonSummary {
  readonly archived: boolean;
  /** How the person is drawn, for a caller that asked. */
  readonly avatar?: PersonAvatarDescriptor;
  readonly id: string;
  readonly name: string;
}

export interface RelationshipPersonBoundary {
  inspect(
    command: PeopleActor & {
      readonly lock: boolean;
      readonly personIds: readonly string[];
      readonly transaction: PeopleTransaction;
    },
  ): Promise<RelationshipPersonInspection>;
  summarize(
    command: PeopleActor & {
      /** Whether each summary also says how the person is drawn. */
      readonly avatars?: boolean;
      readonly personIds: readonly string[];
      readonly transaction: PeopleTransaction;
    },
  ): Promise<readonly RelationshipPersonSummary[]>;
}

/** Import restores historical children even when the source person is soft deleted. */
export interface ImportedPersonReference {
  existsForImport(
    command: {
      readonly workspaceId: string;
      readonly personIds: readonly string[];
      readonly transaction: PeopleTransaction;
    },
  ): Promise<boolean>;
}
