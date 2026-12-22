import { type APIRequestContext, expect } from "@playwright/test";
import { origin, password } from "./env.ts";
import {
  mailToken,
  type MailTokenOptions,
  type TokenReader,
  verifyEmailLinkToken,
} from "./mail.ts";

/* API fixtures: account and person setup through the public gateway. */

export interface Registration {
  readonly email: string;
  readonly firstName: string;
  readonly lastName: string;
  readonly workspaceName: string;
}

/**
 * Registers a first workspace owner; expects the API's 202. `request` keeps
 * the registering browser's verifier cookie, so verify with the same context.
 */
export async function register(
  request: APIRequestContext,
  registration: Registration,
): Promise<void> {
  expect((await request.post(`${origin}/api/v1/registrations`, {
    data: { ...registration, password },
    headers: { origin },
  })).status()).toBe(202);
}

/**
 * Verifies `email` with the token `read` finds in its mail; expects the API's
 * 200.
 */
export async function verifyEmail(
  request: APIRequestContext,
  email: string,
  read: TokenReader = verifyEmailLinkToken,
  options: MailTokenOptions = {},
): Promise<void> {
  expect((await request.post(`${origin}/api/v1/email-verifications`, {
    data: { token: await mailToken(request, email, read, options) },
    headers: { origin },
  })).status()).toBe(200);
}

/** Registers and verifies a first workspace owner through the API. */
export async function registerVerified(
  request: APIRequestContext,
  registration: Registration,
  read: TokenReader = verifyEmailLinkToken,
  options: MailTokenOptions = {},
): Promise<void> {
  await register(request, registration);
  await verifyEmail(request, registration.email, read, options);
}

export interface PersonName {
  readonly givenName: string;
  readonly familyName?: string;
}

/**
 * Creates a person in the session's active workspace through the API and
 * returns its id; expects the API's 201. `request` is the signed-in page's
 * `page.request`.
 */
export async function createPerson(
  request: APIRequestContext,
  name: PersonName,
): Promise<string> {
  const response = await request.post(`${origin}/api/v1/people`, {
    data: { ...name, isPartial: false },
    headers: { origin },
  });
  expect(response.status()).toBe(201);
  return (await response.json() as { person: { id: string } }).person.id;
}

/**
 * Deletes a person in the session's active workspace as a member does: reads
 * the deletion impact, then confirms it; expects the API's 200. `request` is
 * the signed-in page's `page.request`.
 */
export async function deletePerson(
  request: APIRequestContext,
  personId: string,
): Promise<void> {
  const impact = await request.get(
    `${origin}/api/v1/people/${personId}/deletion-impact`,
  );
  expect(impact.status()).toBe(200);
  const { impact: body } = await impact.json() as {
    readonly impact: {
      readonly confirmation: string;
      readonly person: { readonly updatedAt: string };
    };
  };
  expect((await request.delete(`${origin}/api/v1/people/${personId}`, {
    data: {
      confirmation: body.confirmation,
      expectedUpdatedAt: body.person.updatedAt,
    },
    headers: { origin },
  })).status()).toBe(200);
}

/**
 * Creates something else in that workspace: posts `data` to `/api/v1${path}`
 * and answers what came back; expects the API to take it.
 */
export async function post(
  request: APIRequestContext,
  path: string,
  data: Readonly<Record<string, unknown>>,
): Promise<Record<string, unknown>> {
  const response = await request.post(`${origin}/api/v1${path}`, {
    data,
    headers: { origin },
  });
  expect(response.ok(), `${path}: ${await response.text()}`).toBe(true);
  return await response.json() as Record<string, unknown>;
}
