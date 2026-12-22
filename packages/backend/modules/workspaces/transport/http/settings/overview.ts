/**
 * Every setting's current value, for the page that leads to them all.
 *
 * One read of the `settings-overview` read model, so that page asks once
 * rather than once per setting. What the member's role may not open on its
 * own page is absent from the answer, not a refusal: the rest is still theirs
 * to read.
 */

import { Hono } from "hono";
import { getSettingsOverview } from "../../../../../../contracts/routes/settings.ts";
import {
  definedProblem,
  type ProblemDefinition,
} from "../../../../../../http-kit/problem.ts";
import { mount } from "../../../../../../http-kit/route.ts";
import {
  type ActorEnv,
  requireActor,
  sessionActor,
} from "../../../../../../http-kit/session.ts";
import { privateJson, type SettingsHttpServices } from "./shared.ts";

/** What the settings overview is served from. */
export type SettingsOverviewHttpServices = Pick<
  SettingsHttpServices,
  "browserSecurity" | "overview" | "protectedSessions"
>;

export const OVERVIEW_FORBIDDEN: ProblemDefinition = {
  code: "settings_forbidden",
  detail: "Your active workspace membership no longer permits this view.",
  status: 403,
  title: "Settings unavailable",
};
export const OVERVIEW_NOT_LOADED: ProblemDefinition = {
  code: "settings_unavailable",
  detail: "Your settings could not be loaded.",
  status: 503,
  title: "Settings unavailable",
};

export function createOverviewRoutes(
  services: SettingsOverviewHttpServices,
): Hono<ActorEnv> {
  const routes = new Hono<ActorEnv>();

  mount(
    routes,
    getSettingsOverview,
    sessionActor(services),
    async (context) => {
      const actor = await requireActor(context);
      if (actor instanceof Response) return actor;
      const result = await services.overview.get(actor).catch(() => undefined);
      if (result?.status === "ready") return privateJson(context, result);
      return definedProblem(
        context,
        result ? OVERVIEW_FORBIDDEN : OVERVIEW_NOT_LOADED,
      );
    },
  );
  return routes;
}
