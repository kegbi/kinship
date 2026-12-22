/**
 * Test support: the application layout's own markup.
 *
 * It is read from `ApplicationLayout.astro`, so a suite never tests a copy
 * that has drifted from the page. The few expressions the layout computes are
 * answered here: template ids come from `features/shell/templates.ts`, and
 * classes, icons, and the main navigation, which no script looks for, are
 * left out.
 */

import { readFileSync } from "node:fs";
import * as templates from "../features/shell/templates.ts";

const THEMES = ["system", "light", "dark"].map((theme) =>
  `<label><input type="radio" name="theme" value="${theme}">${theme}</label>`
).join("");

function templateId(name: string): string {
  const id = (templates as Record<string, unknown>)[name];
  if (typeof id !== "string") throw new Error(`The layout names ${name}.`);
  return id;
}

const layout = readFileSync(
  "apps/web/src/layouts/ApplicationLayout.astro",
  "utf8",
);

const body = /<body[^>]*>([\s\S]*)<\/body>/.exec(layout)![1]!
  .replace(/\{\/\*[\s\S]*?\*\/\}/g, "")
  .replace(/\{navigation\.map\([\s\S]*?<\/(?:a|span)>\)\}/g, "")
  .replace(/\{themes\.map\([\s\S]*?<\/label>\)\}/g, THEMES)
  .replace(/<Icon [^>]*\/>/g, "")
  .replace(/\sclass=\{[^<>]*?\}(?=[\s>])/g, "")
  .replace(
    /\sid=\{(\w+)\}/g,
    (_all, name: string) => ` id="${templateId(name)}"`,
  );

/** The whole body of a signed-in page, holding `page` as its content. */
export function shellMarkup(page = '<main id="main-content"></main>'): string {
  return body.replace("<slot />", page);
}

/** The toast region and its template, for a suite that expects a message. */
export const TOAST_REGION = /<ul id="app-toasts"[\s\S]*?<\/template>/.exec(
  body,
)![0];
