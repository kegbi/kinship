/** What the legal review calls a document, and where it goes on to. */

import type { LegalDocument } from "../../../../../packages/contracts/generated/auth-client.ts";

const TITLES: Readonly<Record<string, string>> = {
  privacy: "Privacy policy",
  terms: "Terms of service",
};

export const documentTitle = (document: LegalDocument): string =>
  TITLES[document.documentType] ?? "Policy";

/**
 * Where the review continues once nothing is left to accept: the protected
 * path `next` names, or Today when it names anything else, including the
 * review itself.
 */
export function safeNext(search: string): string {
  const requested = new URLSearchParams(search).get("next");
  return (requested === "/app" || requested?.startsWith("/app/")) &&
      !requested.startsWith("/app/compliance")
    ? requested
    : "/app";
}
