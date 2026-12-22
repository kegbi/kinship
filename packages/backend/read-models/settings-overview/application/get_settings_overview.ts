/**
 * The settings overview: each setting's current value, in one read.
 *
 * It is split by who may know it. What only owners and admins manage — the
 * members, the files, the export and import times, and the API tokens — is
 * absent for any other member, whose overview never even reads it. The
 * member's own account is `identity`'s to answer.
 */

import type { Clock } from "../../../shared-kernel/clock.ts";
import type { Failure } from "../../../shared-kernel/result.ts";
import type { TransactionRunner } from "../../../shared-kernel/transaction.ts";
import type { IdentityAccountOverviewFacade } from "../../../modules/identity/public.ts";
import {
  actorMayRead,
  type ActorRevalidation,
  privileged,
} from "../../../modules/workspaces/public.ts";

export interface SettingsOverviewActor {
  readonly memberId: string;
  readonly role: "admin" | "member" | "owner";
  readonly userId: string;
  readonly workspaceId: string;
}

export interface SettingsOverviewTransaction {
  readonly opaque: unknown;
}

/** What every member may read. */
export interface MemberSettings {
  readonly preferences: {
    readonly locale: string;
    /** The zone in effect: the member's, else the workspace's, else UTC. */
    readonly timezone: string;
    readonly measurementSystem: "imperial" | "metric";
  };
  readonly workspace: {
    readonly name: string;
    /** Absent until the workspace chooses one. */
    readonly defaultCurrency?: string;
    readonly defaultReminderTime: string;
    /** The zone in effect: the workspace's, else UTC. */
    readonly timezone: string;
  };
  /** The entries in use; an archived one is not counted. */
  readonly lists: {
    readonly contactMethodTypes: number;
    readonly relationshipTypes: number;
    readonly tags: number;
  };
}

/** What the pages only owners and admins may open show. */
export interface AdministeredSettings {
  /** The active members, and the invitations still waiting for an answer. */
  readonly members: { readonly active: number; readonly invited: number };
  /** What the storage page totals. */
  readonly files: { readonly count: number; readonly bytes: number };
  /** Absent until an export, or an import, has completed. */
  readonly lastExportAt?: string;
  readonly lastImportAt?: string;
  /** Personal tokens that still work, whoever in the workspace holds them. */
  readonly apiTokens: number;
}

export interface SettingsOverviewRepository {
  readAdministered(command: {
    readonly now: Date;
    readonly transaction: SettingsOverviewTransaction;
    readonly workspaceId: string;
  }): Promise<AdministeredSettings>;
  readMember(command: {
    readonly memberId: string;
    readonly transaction: SettingsOverviewTransaction;
    readonly workspaceId: string;
  }): Promise<MemberSettings | undefined>;
}

export type SettingsOverviewResult =
  | Failure<"forbidden">
  | (
    & {
      readonly status: "ready";
      readonly profile: { readonly name: string; readonly email: string };
      /** The member's own live sessions, the one asking included. */
      readonly sessions: number;
    }
    & MemberSettings
    & Partial<AdministeredSettings>
  );

export interface SettingsOverview {
  get(actor: SettingsOverviewActor): Promise<SettingsOverviewResult>;
}

export function createSettingsOverview(dependencies: {
  readonly accounts: IdentityAccountOverviewFacade;
  readonly actors: ActorRevalidation;
  readonly clock: Clock;
  readonly repository: SettingsOverviewRepository;
  readonly transaction: TransactionRunner<SettingsOverviewTransaction>;
}): SettingsOverview {
  return {
    async get(actor) {
      if (!await actorMayRead(dependencies, actor)) {
        return { status: "forbidden" };
      }
      const { memberId, userId, workspaceId } = actor;
      const now = dependencies.clock.now();
      return await dependencies.transaction.run<SettingsOverviewResult>(
        async (transaction) => {
          const account = await dependencies.accounts.readOverview({
            now,
            transaction,
            userId,
          });
          const member = await dependencies.repository.readMember({
            memberId,
            transaction,
            workspaceId,
          });
          if (!account || !member) return { status: "forbidden" };
          return {
            status: "ready",
            profile: { name: account.name, email: account.email },
            preferences: member.preferences,
            sessions: account.sessions,
            workspace: member.workspace,
            lists: member.lists,
            ...(privileged(actor)
              ? await dependencies.repository.readAdministered({
                now,
                transaction,
                workspaceId,
              })
              : {}),
          };
        },
        { workspaceId },
      );
    },
  };
}
