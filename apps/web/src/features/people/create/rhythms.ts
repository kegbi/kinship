/**
 * How often to be in touch with somebody new. These few are offered while
 * adding them; any other rhythm is set on their page.
 */

import type { CadenceCreateInput } from "../../../../../../packages/contracts/generated/auth-client.ts";
import { everyWords, sentence } from "../../../lib/when.ts";

export type Rhythm = Pick<
  CadenceCreateInput,
  "intervalCount" | "intervalUnit"
>;

export const RHYTHMS: readonly Rhythm[] = [
  { intervalCount: 1, intervalUnit: "week" },
  { intervalCount: 2, intervalUnit: "week" },
  { intervalCount: 1, intervalUnit: "month" },
  { intervalCount: 3, intervalUnit: "month" },
];

export function rhythmWords(rhythm: Rhythm | undefined): string {
  return rhythm
    ? sentence(everyWords(rhythm.intervalCount, rhythm.intervalUnit))
    : "No rhythm";
}
