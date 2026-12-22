/** What a file brings or brought, in the parts it has something in. */

import type { ImportReport } from "../../../../../../packages/contracts/generated/auth-client.ts";
import { Icon } from "@/components/ui/icon.tsx";
import { chevronDownIcon } from "../../../lib/icons.ts";
import { reportLines } from "./report.ts";

export function ReportParts(
  props: { readonly done?: boolean; readonly report: ImportReport },
) {
  const { done = false, report } = props;
  const { came, left, look, named } = reportLines(report, done);
  const parts = ([
    [done ? "Came in" : "Comes in", came],
    ["Worth a look", look],
    ["Left out", left],
  ] as const).filter(([, lines]) => lines.length > 0);
  return (
    <>
      {parts.length === 0 ? null : (
        <dl className="import-parts">
          {parts.map(([label, lines]) => (
            <div key={label}>
              <dt>{label}</dt>
              {lines.map((line, index) => <dd key={index}>{line}</dd>)}
            </div>
          ))}
        </dl>
      )}
      {named.length === 0 ? null : (
        <details className="folded">
          <summary className="add-more">
            What {done ? "was" : "is"} left out, in Monica’s words{" "}
            <Icon path={chevronDownIcon} />
          </summary>
          <p className="hint">{named.join(", ")}</p>
        </details>
      )}
    </>
  );
}
