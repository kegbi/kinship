import { describe, expect, it } from "vitest";
import {
  closedDialog,
  type DialogEvent,
  type DialogState,
  sessionDialogReducer,
} from "./session-dialog-state.ts";

const credentials: DialogState = { error: undefined, phase: "credentials" };
const signingIn: DialogState = { error: undefined, phase: "signing-in" };
const mfa: DialogState = { error: undefined, phase: "mfa" };
const verifying: DialogState = { error: undefined, phase: "verifying" };
const reloading: DialogState = { error: undefined, phase: "reloading" };

const table: ReadonlyArray<
  readonly [string, DialogState, DialogEvent, DialogState]
> = [
  [
    "opens when the session is lost",
    closedDialog,
    { type: "lost" },
    credentials,
  ],
  ["a second loss keeps the one dialog", mfa, { type: "lost" }, mfa],
  [
    "submitting credentials goes busy and clears the last error",
    { error: "Wrong password.", phase: "credentials" },
    { type: "submit-credentials" },
    signingIn,
  ],
  [
    "credentials cannot be submitted twice",
    signingIn,
    { type: "submit-credentials" },
    signingIn,
  ],
  [
    "credentials cannot be submitted while closed",
    closedDialog,
    { type: "submit-credentials" },
    closedDialog,
  ],
  [
    "rejected credentials return to the form with the reason",
    signingIn,
    { message: "Wrong password.", type: "rejected" },
    { error: "Wrong password.", phase: "credentials" },
  ],
  ["a second factor is asked for", signingIn, { type: "mfa-required" }, mfa],
  ["submitting the factor goes busy", mfa, { type: "submit-mfa" }, verifying],
  [
    "a rejected factor returns to the factor form",
    verifying,
    { message: "Not valid.", type: "rejected" },
    { error: "Not valid.", phase: "mfa" },
  ],
  [
    "an expired challenge restarts at credentials",
    verifying,
    { message: "Expired.", type: "restart" },
    { error: "Expired.", phase: "credentials" },
  ],
  [
    "sign-in without a factor finishes",
    signingIn,
    { type: "signed-in" },
    closedDialog,
  ],
  ["the factor finishes", verifying, { type: "signed-in" }, closedDialog],
  [
    "a different member reloads the page",
    verifying,
    { type: "different-member" },
    reloading,
  ],
  [
    "cancel closes the credentials form",
    credentials,
    { type: "cancel" },
    closedDialog,
  ],
  ["cancel closes the factor form", mfa, { type: "cancel" }, closedDialog],
  [
    "cancel is ignored while a request is busy",
    signingIn,
    { type: "cancel" },
    signingIn,
  ],
  [
    "cancel is ignored while verifying",
    verifying,
    { type: "cancel" },
    verifying,
  ],
  [
    "nothing leaves the reloading state",
    reloading,
    { type: "cancel" },
    reloading,
  ],
  [
    "a stray answer while closed changes nothing",
    closedDialog,
    { type: "signed-in" },
    closedDialog,
  ],
];

describe("session dialog reducer", () => {
  it.each(table)("%s", (_name, state, event, expected) => {
    expect(sessionDialogReducer(state, event)).toEqual(expected);
  });
});
