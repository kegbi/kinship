/**
 * Exporting a workspace, and one person's vCard, over HTTP.
 *
 * Six routes: the history, the two steps that turn it into a link, the link
 * itself, a single person's card, and the directory selection's cards
 * (GAP-051), which is posted from the page rather than opened as a link. The
 * problem responder, the session cookie, the origin check, the kernel status
 * map, and the download response came from `packages/http-kit` (GAP-019,
 * GAP-020).
 *
 * The two routes that serve bytes are opened from a link, not from the
 * application, so they take the workspace from the query string rather than
 * from the header the rest of the API uses. `installExportLinkSessions`
 * installs their one session resolution for that workspace, and the
 * composition root calls it in front of the legal guard (AUD-K1), so the
 * workspace the guard checks is the one the route acts in.
 *
 * Every outage names what did not happen — history not loaded, artifact not
 * completed, reference not issued, artifact not read — because each is a
 * different thing to retry.
 */

import { type Env, Hono } from "hono";
import type { ExportManagement } from "../../public.ts";
import {
  type createProtectedSessionCoordinator,
  privileged,
} from "../../../workspaces/public.ts";
import {
  createExportDownload,
  createWorkspaceExport,
  downloadExport,
  downloadExportQuery,
  exportPeopleVCards,
  exportPersonVCard,
  exportPersonVCardQuery,
  listExports,
} from "../../../../../contracts/routes/exports.ts";
import {
  exportRequest,
  peopleVCardInput,
} from "../../../../../contracts/schemas/exports.ts";
import { uuid } from "../../../../../contracts/schemas/shared.ts";
import { honoPath } from "../../../../../contracts/registry.ts";
import type { BrowserSecurityPolicy } from "../../../../../http-kit/security_policy.ts";
import { fileDownload } from "../../../../../http-kit/downloads.ts";
import {
  failureResponder,
  type FailureTable,
} from "../../../../../http-kit/failures.ts";
import { requireMatchingOrigin } from "../../../../../http-kit/origin.ts";
import { requireRecentAuthentication } from "../../../../../http-kit/reauthentication.ts";
import {
  definedProblem,
  type ProblemDefinition,
} from "../../../../../http-kit/problem.ts";
import { mount } from "../../../../../http-kit/route.ts";
import {
  type ActorEnv,
  requireActor,
  sessionActor,
  type SessionOptions,
  sessionResolution,
} from "../../../../../http-kit/session.ts";
import {
  parseJsonBody,
  parseQuery,
  parseValue,
} from "../../../../../http-kit/validate.ts";

type ProtectedSessions = ReturnType<typeof createProtectedSessionCoordinator>;
export interface ExportHttpServices {
  readonly browserSecurity: BrowserSecurityPolicy;
  readonly exports: ExportManagement;
  readonly protectedSessions: Pick<
    ProtectedSessions,
    "reauthenticate" | "resolve"
  >;
}

/**
 * The routes opened from a link, and the query parameter naming their
 * workspace.
 */
const EXPORT_WORKSPACE_LINKS = {
  options: { workspaceQuery: "workspaceId" } satisfies SessionOptions,
  routes: [downloadExport, exportPersonVCard],
} as const;

/**
 * Installs the link routes' session resolution, for the workspace their query
 * names, on the app that serves them.
 *
 * The caller mounts this in front of its app-wide resolution: the first
 * installer is the one every later reader shares, so the legal guard checks
 * the workspace the link acts in rather than the header's.
 */
export function installExportLinkSessions<E extends Env>(
  app: Hono<E>,
  services: Pick<ExportHttpServices, "browserSecurity" | "protectedSessions">,
): void {
  const resolution = sessionResolution(
    services,
    EXPORT_WORKSPACE_LINKS.options,
  );
  for (const route of EXPORT_WORKSPACE_LINKS.routes) {
    app.on([route.method.toUpperCase()], [honoPath(route.path)], resolution);
  }
}

const EXPORT_NOT_FOUND: ProblemDefinition = {
  code: "export_not_found",
  detail: "This export does not exist in the active workspace.",
  status: 404,
  title: "Export unavailable",
};

/** What a refused export says. */
export const EXPORT_FAILURES: FailureTable = {
  fallback: EXPORT_NOT_FOUND,
  statuses: {
    expired: {
      code: "export_download_expired",
      detail:
        "Create a new short-lived download reference from export history.",
      status: 410,
      title: "Download expired",
    },
    forbidden: {
      code: "export_forbidden",
      detail:
        "Workspace export is available to owners and administrators only.",
      title: "Export unavailable",
    },
    "not-found": {
      code: EXPORT_NOT_FOUND.code,
      detail: EXPORT_NOT_FOUND.detail,
      title: EXPORT_NOT_FOUND.title,
    },
    "too-large": {
      code: "export_too_large",
      detail: "This portable profile supports at most 500 people.",
      status: 413,
      title: "Export too large",
    },
  },
};

const failure = failureResponder(EXPORT_FAILURES);

const EXPORT_FORMAT_INVALID: ProblemDefinition = {
  code: "export_format_invalid",
  detail: "Choose JSON, CSV, or vCard.",
  status: 400,
  title: "Export format invalid",
};
const EXPORT_HISTORY_UNAVAILABLE: ProblemDefinition = {
  code: "exports_unavailable",
  detail: "Export history could not be loaded.",
  status: 503,
  title: "Exports unavailable",
};
const EXPORT_NOT_COMPLETED: ProblemDefinition = {
  code: "export_failed",
  detail: "The export artifact could not be completed.",
  status: 503,
  title: "Export failed",
};
const DOWNLOAD_NOT_ISSUED: ProblemDefinition = {
  code: "exports_unavailable",
  detail: "A download reference could not be issued.",
  status: 503,
  title: "Exports unavailable",
};
const EXPORT_ARTIFACT_UNAVAILABLE: ProblemDefinition = {
  code: "export_artifact_unavailable",
  detail: "The export artifact could not be read.",
  status: 503,
  title: "Export unavailable",
};
const VCARD_UNAVAILABLE: ProblemDefinition = {
  code: "vcard_unavailable",
  detail: "This person could not be exported right now.",
  status: 503,
  title: "vCard unavailable",
};

const VCARD_SELECTION_INVALID: ProblemDefinition = {
  code: "validation_failed",
  detail: "Select between 1 and 100 different people.",
  status: 400,
  title: "Invalid selection",
};
const VCARD_SELECTION_FORBIDDEN: ProblemDefinition = {
  code: "people_forbidden",
  detail: "Your active workspace membership no longer permits this export.",
  status: 403,
  title: "vCard unavailable",
};
const VCARD_SELECTION_EMPTY: ProblemDefinition = {
  code: "person_not_found",
  detail: "None of the selected people exists in the active workspace.",
  status: 404,
  title: "vCard unavailable",
};
const VCARD_SELECTION_UNAVAILABLE: ProblemDefinition = {
  code: "vcard_unavailable",
  detail: "These people could not be exported right now.",
  status: 503,
  title: "vCard unavailable",
};

/** Every problem this file answers on its own, for the pinning suite. */
export const EXPORT_PROBLEMS: readonly ProblemDefinition[] = [
  DOWNLOAD_NOT_ISSUED,
  EXPORT_ARTIFACT_UNAVAILABLE,
  EXPORT_FORMAT_INVALID,
  EXPORT_HISTORY_UNAVAILABLE,
  EXPORT_NOT_COMPLETED,
  EXPORT_NOT_FOUND,
  VCARD_SELECTION_EMPTY,
  VCARD_SELECTION_FORBIDDEN,
  VCARD_SELECTION_INVALID,
  VCARD_SELECTION_UNAVAILABLE,
  VCARD_UNAVAILABLE,
];

/** An outage, whichever shape the use case reported it in. */
const unavailable = () => ({ status: "unavailable" as const });

export function createExportRoutes(
  services: ExportHttpServices,
): Hono<ActorEnv> {
  const routes = new Hono<ActorEnv>();
  const session = sessionActor(services);
  const linkSession = sessionActor(services, EXPORT_WORKSPACE_LINKS.options);
  const origin = requireMatchingOrigin(services.browserSecurity);

  mount(routes, listExports, session, async (context) => {
    const actor = await requireActor(context);
    if (actor instanceof Response) return actor;
    const result = await services.exports.list(actor).catch(unavailable);
    if (result.status === "forbidden") return failure(context, result);
    if (result.status !== "ready") {
      return definedProblem(context, EXPORT_HISTORY_UNAVAILABLE);
    }
    context.header("Cache-Control", "private, no-store");
    return context.json({ exports: result.exports });
  });

  mount(routes, createWorkspaceExport, origin, session, async (context) => {
    // The body is optional: no body, or no format, is the portable JSON.
    const raw = await context.req.text();
    const request = parseValue(
      exportRequest,
      raw.trim() === "" ? {} : (() => {
        try {
          return JSON.parse(raw) as unknown;
        } catch {
          return undefined;
        }
      })(),
    );
    if ("errors" in request) {
      return definedProblem(context, EXPORT_FORMAT_INVALID);
    }
    const actor = await requireActor(context);
    if (actor instanceof Response) return actor;
    // Exporting the workspace's data is a sensitive action (REL-137): free
    // inside the three-hour grace, otherwise it carries the current password.
    // A member is refused by the use case before anything is read (AUD-K5),
    // so no password is asked of a role that may not export.
    const refused = privileged(actor)
      ? await requireRecentAuthentication(
        context,
        services,
        request.data.password,
      )
      : undefined;
    if (refused) return refused;
    const result = await services.exports.createWorkspace(
      actor,
      request.data.format ?? "json",
    ).catch(unavailable);
    if (result.status === "forbidden" || result.status === "too-large") {
      return failure(context, result);
    }
    if (result.status !== "completed") {
      return definedProblem(context, EXPORT_NOT_COMPLETED);
    }
    context.header("Cache-Control", "private, no-store");
    return context.json(result, 201);
  });

  mount(
    routes,
    createExportDownload,
    origin,
    session,
    async (context) => {
      const exportId = parseValue(uuid, context.req.param("exportId"));
      if ("errors" in exportId) {
        return definedProblem(context, EXPORT_NOT_FOUND);
      }
      const actor = await requireActor(context);
      if (actor instanceof Response) return actor;
      const result = await services.exports.createDownload(
        actor,
        exportId.data,
      ).catch(unavailable);
      if (result.status === "forbidden" || result.status === "not-found") {
        return failure(context, result);
      }
      if (result.status !== "ready") {
        return definedProblem(context, DOWNLOAD_NOT_ISSUED);
      }
      context.header("Cache-Control", "private, no-store");
      return context.json(result, 201);
    },
  );

  mount(routes, downloadExport, linkSession, async (context) => {
    const exportId = parseValue(uuid, context.req.param("exportId"));
    const query = parseQuery(context, downloadExportQuery);
    if (
      "errors" in exportId || "errors" in query
    ) return definedProblem(context, EXPORT_NOT_FOUND);
    const actor = await requireActor(context);
    if (actor instanceof Response) return actor;
    const result = await services.exports.download(
      actor,
      exportId.data,
      query.data.token,
    ).catch(unavailable);
    if (
      result.status === "forbidden" || result.status === "not-found" ||
      result.status === "expired"
    ) return failure(context, result);
    if (result.status !== "ready") {
      return definedProblem(context, EXPORT_ARTIFACT_UNAVAILABLE);
    }
    return fileDownload(result);
  });

  mount(routes, exportPersonVCard, linkSession, async (context) => {
    const personId = parseValue(uuid, context.req.param("personId"));
    const query = parseQuery(context, exportPersonVCardQuery);
    if ("errors" in personId || "errors" in query) {
      return definedProblem(context, EXPORT_NOT_FOUND);
    }
    const actor = await requireActor(context);
    if (actor instanceof Response) return actor;
    const result = await services.exports.exportVCard(actor, personId.data)
      .catch(unavailable);
    if (result.status === "not-found") return failure(context, result);
    if (result.status !== "ready") {
      return definedProblem(context, VCARD_UNAVAILABLE);
    }
    return fileDownload(result);
  });

  mount(routes, exportPeopleVCards, origin, session, async (context) => {
    const input = await parseJsonBody(context, peopleVCardInput);
    if ("errors" in input) {
      return definedProblem(context, VCARD_SELECTION_INVALID, input.errors);
    }
    const actor = await requireActor(context);
    if (actor instanceof Response) return actor;
    const result = await services.exports.exportVCards(
      actor,
      input.data.personIds,
    ).catch(unavailable);
    if (result.status === "forbidden") {
      return definedProblem(context, VCARD_SELECTION_FORBIDDEN);
    }
    if (result.status === "not-found") {
      return definedProblem(context, VCARD_SELECTION_EMPTY);
    }
    if (result.status !== "ready") {
      return definedProblem(context, VCARD_SELECTION_UNAVAILABLE);
    }
    const response = fileDownload(result);
    response.headers.set("X-Skipped-Count", String(result.skipped));
    return response;
  });
  return routes;
}
