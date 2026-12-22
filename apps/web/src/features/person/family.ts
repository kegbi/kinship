/**
 * Who comes first in "Family and friends". Every workspace names its own
 * kinds of relationship, so closeness is read from the word itself, and a
 * word this does not know stands at the end.
 */

import type {
  RelationshipType,
  RelationshipWithDisplay,
} from "../../../../../packages/contracts/generated/auth-client.ts";

const CIRCLES: readonly RegExp[] = [
  /(?<!ex-)\b(partner|spouse|wife|husband|fianc\w*|girlfriend|boyfriend|dating|lover|in love|loved by)/u,
  /\b(parent|mother|father|mum|mom|dad|child|son|daughter|sibling|brother|sister|step\w+)\b(?!-in-law)/u,
  /\b(grand\w+|aunt|uncle|niece|nephew|cousin|god\w+|family|relative)\b|-in-law\b/u,
  /\bbest friend\b/u,
  /\bfriend\b/u,
];

function circle(label: string): number {
  const word = label.toLowerCase();
  const found = CIRCLES.findIndex((words) => words.test(word));
  return found < 0 ? CIRCLES.length : found;
}

/** The closest first; inside a circle the order they came in. */
export function closestFirst(
  relationships: readonly RelationshipWithDisplay[],
): readonly RelationshipWithDisplay[] {
  return relationships
    .map((relationship) => ({
      circle: circle(relationship.display.label),
      relationship,
    }))
    .sort((left, right) => left.circle - right.circle)
    .map(({ relationship }) => relationship);
}

/** One word somebody can be to this person, and how that is kept. */
export interface KinWord {
  readonly label: string;
  /** The word is the other end of the type: kept from the other person. */
  readonly reversed: boolean;
  readonly typeId: string;
}

/**
 * Every word there is for who somebody is to this person. A type reads one
 * way from each end, "parent" and "child"; the far end is offered only where
 * no type of its own says it.
 */
export function kinWords(
  types: readonly RelationshipType[],
): readonly KinWord[] {
  const said = new Set(
    types.map(({ forwardLabel }) => forwardLabel.toLowerCase()),
  );
  return types.flatMap(({ forwardLabel, id, reverseLabel }) => {
    const word = { label: forwardLabel, reversed: false, typeId: id };
    if (said.has(reverseLabel.toLowerCase())) return [word];
    said.add(reverseLabel.toLowerCase());
    return [word, { label: reverseLabel, reversed: true, typeId: id }];
  });
}
