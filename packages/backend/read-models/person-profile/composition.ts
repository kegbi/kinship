/**
 * Person-profile composition. Only a declared composition root imports it.
 */

import type { StartingLists } from "../../modules/workspaces/public.ts";
import type { SharedComposition } from "../../platform/composition.ts";
import { PostgresPersonProfileRepository } from "./adapters/postgres/person_profile_repository.ts";
import { createPersonProfile, type PersonRailSources } from "./public.ts";

/**
 * `rail` is the owning modules' public reads the person rail is composed
 * from (AUD-Q3); the root passes the use cases it composed for those modules,
 * and this read model adds the favorite notes it reads itself.
 * `startingLists` is how `workspaces` fills a list the profile found empty.
 */
export function composePersonProfile(
  shared: SharedComposition,
  rail?: Omit<PersonRailSources, "notes">,
  startingLists?: StartingLists,
) {
  const repository = new PostgresPersonProfileRepository(shared.database);
  return createPersonProfile({
    actors: shared.actors,
    ...(rail ? { rail: { ...rail, notes: repository } } : {}),
    repository,
    ...(startingLists ? { startingLists } : {}),
    transaction: shared.peopleTransaction,
  });
}
