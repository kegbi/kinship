import type { TransactionScope } from "../../../shared-kernel/transaction.ts";
import type { Failure } from "../../../shared-kernel/result.ts";
import {
  actorMayRead,
  type ActorRevalidation,
} from "../../../modules/workspaces/public.ts";

export interface ReadModelTransaction {
  readonly opaque: unknown;
}
import type { CommunicationRecord } from "../../../modules/interactions/public.ts";
import type {
  ActivityReportActor,
  ActivityReportItem,
} from "../../activity-report/public.ts";

export interface RecentActivityScope {
  /** Whether calls and conversations are read beside notes and activities. */
  readonly communications: boolean;
}

export interface TodayInteractionsRepository {
  getFavoriteNotes(
    command: ActivityReportActor & {
      readonly favoriteLimit: number;
    },
  ): Promise<
    | {
      readonly items: readonly Extract<
        ActivityReportItem,
        { readonly kind: "note" }
      >[];
      readonly status: "ready";
    }
    | Failure<"forbidden">
  >;
  /** The kinds of interaction the workspace shows, newest first. */
  getRecentActivity(
    command: ActivityReportActor & RecentActivityScope & {
      readonly recentLimit: number;
    },
  ): Promise<
    | {
      readonly items: readonly (ActivityReportItem | CommunicationRecord)[];
      readonly status: "ready";
    }
    | Failure<"forbidden">
  >;
}

/**
 * Read models carry no actor join of their own. The `workspaces` port answers
 * whether the actor may still read this workspace — without a lock, because
 * these paths take none — and the repository scopes by workspace alone.
 */
export function createTodayInteractions(dependencies: {
  readonly actors: ActorRevalidation;
  readonly transaction: {
    run<T>(
      work: (transaction: ReadModelTransaction) => Promise<T>,
      scope?: TransactionScope,
    ): Promise<T>;
  };
  readonly repository: TodayInteractionsRepository;
}) {
  const readable = async (
    actor: {
      readonly memberId: string;
      readonly role: "admin" | "member" | "owner";
      readonly userId: string;
      readonly workspaceId: string;
    },
  ): Promise<boolean> => await actorMayRead(dependencies, actor);

  return {
    getFavoriteNotes: async (actor: ActivityReportActor) =>
      await readable(actor)
        ? await dependencies.repository.getFavoriteNotes({
          ...actor,
          favoriteLimit: 8,
        })
        : { status: "forbidden" as const },
    getRecentActivity: async (
      actor: ActivityReportActor,
      scope: RecentActivityScope,
    ) =>
      await readable(actor)
        ? await dependencies.repository.getRecentActivity({
          ...actor,
          ...scope,
          recentLimit: 20,
        })
        : { status: "forbidden" as const },
  };
}

export type TodayInteractions = ReturnType<typeof createTodayInteractions>;
