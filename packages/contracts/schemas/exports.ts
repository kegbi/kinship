/**
 * Workspace exports and vCard downloads: the shapes this surface accepts and
 * answers with.
 *
 * Every schema here is the one the route parses with and the one the
 * generator documents, so a shape cannot tighten in one place and stay loose
 * in the other. GAP-022 moved them out of `apps/api/exports` and out of the
 * hand-encoded OpenAPI literals that used to sit beside them in
 * `tools/contracts/generate.ts`.
 *
 * A schema with an `id` becomes a named component of the published document;
 * anything without one is inlined where it is used.
 */

import { z } from "zod";
import { peopleBulkPersonIds } from "./people.ts";

export const exportDownload = z.strictObject({
  expiresAt: z.iso.datetime({ offset: true }),
  href: z.string(),
  status: z.literal("ready"),
}).meta({ id: "ExportDownload" });

const exportRowSet = z.strictObject({
  count: z.number().int().min(0),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
});

/** The formats a workspace export is produced in. */
export const exportFormat = z.enum(["csv", "json", "vcard"]).meta({
  id: "ExportFormat",
});

/** What a new workspace export asks for; JSON when nothing is said. */
export const exportRequest = z.strictObject({
  format: exportFormat.optional(),
  /**
   * The current password, required only when the session was created three or
   * more hours ago (REL-137); answering `403 reauthentication_required` is how
   * the server asks for it.
   */
  password: z.string().min(1).max(1024).optional().meta({ writeOnly: true }),
}).meta({ id: "ExportRequest" });

export const exportManifest = z.strictObject({
  attachments: z.strictObject({
    count: z.number().int().min(0),
    items: z.array(z.strictObject({
      byteSize: z.number().int().min(0),
      filename: z.string(),
      sha256: z.string().regex(/^[0-9a-f]{64}$/),
    })),
    sha256: z.string().regex(/^[0-9a-f]{64}$/),
  }),
  limitations: z.array(z.string()),
  profile: z.enum(["csv", "monica-json", "vcard"]),
  rows: z.strictObject({
    contactMethods: exportRowSet.optional(),
    dates: exportRowSet.optional(),
    people: exportRowSet,
  }),
  version: z.literal(1),
}).meta({ id: "ExportManifest" });

export const exportSummary = z.strictObject({
  completedAt: z.iso.datetime({ offset: true }).optional(),
  createdAt: z.iso.datetime({ offset: true }),
  error: z.string().optional(),
  expiresAt: z.iso.datetime({ offset: true }).optional(),
  exportId: z.uuid(),
  format: exportFormat,
  manifest: exportManifest,
  status: z.enum([
    "cancelled",
    "completed",
    "expired",
    "failed",
    "pending",
    "running",
  ]),
}).meta({ id: "ExportSummary" });

/** The people one selection vCard is made of (GAP-051, PEOPLE-009). */
export const peopleVCardInput = z.strictObject({
  personIds: peopleBulkPersonIds,
}).meta({ id: "PeopleVCardInput" });
