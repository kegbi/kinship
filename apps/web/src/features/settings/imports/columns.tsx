/**
 * The step a CSV has more than the others: what each of its columns holds.
 * The header has suggested answers already, and the first rows show what is
 * in a column whose name does not say it.
 */

import { type ReactNode, type SubmitEvent, useId, useState } from "react";
import {
  type CsvColumnTarget,
  type CsvPreview,
  type ImportReport,
  mapImportColumns,
} from "../../../../../../packages/contracts/generated/auth-client.ts";
import { Button } from "@/components/ui/button.tsx";
import { settle } from "../../../islands/core/index.ts";
import { COLUMN_NAMES, importProblem } from "./imports.ts";

const EXAMPLES = 3;

function examples({ rows }: CsvPreview, column: number): string {
  const values = rows.map((row) => row[column]?.trim() ?? "").filter(Boolean);
  return [...new Set(values)].slice(0, EXAMPLES).join(", ") ||
    "Empty in the first rows";
}

export function Columns(
  props: {
    /** The way back to another file. */
    readonly back: ReactNode;
    readonly importId: string;
    readonly onFound: (report: ImportReport) => void;
    readonly preview: CsvPreview;
    readonly workspaceId: string;
  },
) {
  const id = useId();
  const { importId, preview, workspaceId } = props;
  const [columns, setColumns] = useState<readonly CsvColumnTarget[]>(
    preview.suggested,
  );
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");

  const submit = async (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setProblem("");
    const answer = await settle(() =>
      mapImportColumns(importId, columns, workspaceId)
    );
    setBusy(false);
    if (answer.data) props.onFound(answer.data.report);
    else setProblem(importProblem(answer.problem));
  };

  return (
    <form method="post" onSubmit={(event) => void submit(event)}>
      <ul className="rows import-rows mb-5">
        {preview.headers.map((header, column) => (
          <li key={column}>
            <div className="row-main">
              <label className="row-title" htmlFor={`${id}-${column}`}>
                {header || `Column ${column + 1}`}
              </label>
              <p className="row-note" id={`${id}-${column}-note`}>
                {examples(preview, column)}
              </p>
            </div>
            <select
              aria-describedby={`${id}-${column}-note`}
              id={`${id}-${column}`}
              onChange={(event) => {
                const target = event.currentTarget.value as CsvColumnTarget;
                setColumns(
                  columns.map((now, index) => index === column ? target : now),
                );
              }}
              value={columns[column]}
            >
              {Object.entries(COLUMN_NAMES).map(([target, name]) => (
                <option key={target} value={target}>{name}</option>
              ))}
            </select>
          </li>
        ))}
      </ul>
      {problem ? <p className="problem mb-4" role="alert">{problem}</p> : null}
      <div className="form-actions">
        <Button disabled={busy} type="submit">Continue</Button>
        {props.back}
      </div>
    </form>
  );
}
