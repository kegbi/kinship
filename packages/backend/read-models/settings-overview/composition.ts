/**
 * Settings-overview composition. Only a declared composition root imports it.
 */

import type { SharedComposition } from "../../platform/composition.ts";
import { PostgresConnectionRunner } from "../../platform/postgres/transactions.ts";
import type { IdentityAccountOverviewFacade } from "../../modules/identity/public.ts";
import { PostgresSettingsOverviewRepository } from "./adapters/postgres/settings_overview_repository.ts";
import { createSettingsOverview } from "./public.ts";

export function composeSettingsOverview(
  shared: SharedComposition,
  ports: { readonly accounts: IdentityAccountOverviewFacade },
) {
  return createSettingsOverview({
    accounts: ports.accounts,
    actors: shared.actors,
    clock: shared.clock,
    repository: new PostgresSettingsOverviewRepository(),
    transaction: new PostgresConnectionRunner(shared.database),
  });
}
