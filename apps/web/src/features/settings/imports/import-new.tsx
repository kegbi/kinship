/**
 * Importing a file, one step at a time: the file, what each column of a CSV
 * holds, what was found and what only a person can say, and how it went.
 *
 * A file is read and checked as soon as it is chosen; nothing comes in before
 * the last button. What was checked is kept, so a step somebody left is taken
 * up again from the list of past imports (`?import=<id>`).
 */

import {
  type ReactNode,
  type Ref,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import {
  commitImport,
  createImportDryRun,
  type CsvPreview,
  getImportReport,
  type ImportReport,
} from "../../../../../../packages/contracts/generated/auth-client.ts";
import { Button } from "@/components/ui/button.tsx";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog.tsx";
import { Icon } from "@/components/ui/icon.tsx";
import { Failed, Loading } from "@/components/ui/states.tsx";
import { buttonVariants } from "@/components/ui/variants.ts";
import { mountIsland, settle, useMember } from "../../../islands/core/index.ts";
import { fileIcon } from "../../../lib/icons.ts";
import {
  clearSessionCache,
  resolveWorkspaceSession,
} from "../../../lib/workspace-context.ts";
import { peopleCount } from "../exports/exports.ts";
import { Columns } from "./columns.tsx";
import {
  importProblem,
  readImportFile,
  resumedImportId,
  rowCount,
} from "./imports.ts";
import {
  answered,
  type Answers,
  firstAnswers,
  monicaChoices,
  typeDecisions,
} from "./questions.ts";
import { Questions } from "./questions.tsx";
import { ReportParts } from "./report-parts.tsx";
import { newPeople, reportLines } from "./report.ts";

export const IMPORT_NEW_ISLAND = "settings-import-new";

type Step =
  | {
    readonly at: "file";
    /** Somebody came back to it, so the focus does too. */
    readonly again?: boolean;
    readonly problem?: ReactNode;
    /** The name of the file that is being read. */
    readonly reading?: string | undefined;
  }
  | { readonly at: "resuming" }
  | { readonly at: "not-resumed"; readonly importId: string }
  | {
    readonly at: "columns";
    readonly importId: string;
    readonly name?: string;
    readonly preview: CsvPreview;
  }
  | {
    readonly at: "found";
    readonly importId: string;
    readonly name?: string;
    readonly report: ImportReport;
  }
  | {
    readonly at: "done";
    readonly importId: string;
    readonly peopleCreated: number;
    readonly peopleReused: number;
    readonly peopleSkippedDeleted: number;
  };

/** Reads a file and has it checked; answers the step that follows. */
async function checked(file: File, workspaceId: string): Promise<Step> {
  const recognized = await readImportFile(file);
  if ("problem" in recognized) return { at: "file", ...recognized };
  const { data, problem } = await settle(() =>
    createImportDryRun(recognized.source, workspaceId)
  );
  if (!data) return { at: "file", problem: importProblem(problem) };
  const { importId } = data;
  const { name } = file;
  return data.status === "mapping"
    ? { at: "columns", importId, name, preview: data.preview }
    : { at: "found", importId, name, report: data.report };
}

/** Takes up a file that was checked before, at the step where it was left. */
async function resumed(importId: string, workspaceId: string): Promise<Step> {
  const { data, problem } = await settle(() =>
    getImportReport(importId, workspaceId)
  );
  if (!data && problem?.status !== 404) return { at: "not-resumed", importId };
  if (data?.status === "pending" && data.preview) {
    return { at: "columns", importId, preview: data.preview };
  }
  if (data?.status === "dry_run") {
    return { at: "found", importId, report: data.report };
  }
  return {
    at: "file",
    problem: data?.status === "completed"
      ? (
        <>
          That file has come in already.{" "}
          <a href={`/app/settings/import/${importId}`}>See its report</a>
        </>
      )
      : "That file isn’t kept any more. Choose it again.",
  };
}

export function NewImport(
  props: {
    /** A file somebody chose before the page was ready for it. */
    readonly initialFile?: File | undefined;
    readonly search?: string;
  },
) {
  const member = useMember();
  const workspaceId = typeof member === "object"
    ? member.workspaceId
    : undefined;
  /** What is to come in: a chosen file, or one that was checked before. */
  const [source, setSource] = useState<
    File | { readonly importId: string } | undefined
  >(() => {
    const importId = resumedImportId(
      props.search ?? globalThis.location.search,
    );
    return props.initialFile ?? (importId ? { importId } : undefined);
  });
  const [step, setStep] = useState<Step>(
    source && "importId" in source
      ? { at: "resuming" }
      : { at: "file", reading: source?.name },
  );
  const [importing, setImporting] = useState(false);
  const [refused, setRefused] = useState("");
  /** Where the focus goes once the import is over, one way or the other. */
  const landing = useRef<HTMLButtonElement | HTMLHeadingElement>(null);

  const choose = (file: File | undefined) => {
    if (!file) return;
    setSource(file);
    setStep({ at: "file", reading: file.name });
  };
  const startOver = () => {
    setSource(undefined);
    setRefused("");
    setStep({ again: true, at: "file" });
  };

  useEffect(() => {
    if (!source || !workspaceId) return;
    let isLatest = true;
    const next = "importId" in source
      ? resumed(source.importId, workspaceId)
      : checked(source, workspaceId);
    // What comes back for a file that was replaced since is dropped.
    void next.then((answer) => {
      if (isLatest) setStep(answer);
    });
    return () => {
      isLatest = false;
    };
  }, [source, workspaceId]);

  if (member === "failed") return <Failed>This page didn’t load.</Failed>;
  if (step.at === "file") {
    return (
      <ChooseFile
        focus={step.again === true}
        onChoose={choose}
        problem={step.problem}
        reading={step.reading}
      />
    );
  }
  if (step.at === "not-resumed") {
    const { importId } = step;
    return (
      <Failed
        onRetry={() => {
          setSource({ importId });
          setStep({ at: "resuming" });
        }}
      >
        That file didn’t load.
      </Failed>
    );
  }
  if (step.at === "resuming" || !workspaceId) return <Loading />;

  const bringIn = async (report: ImportReport, answers: Answers) => {
    setImporting(true);
    setRefused("");
    const { data, problem } = await settle(() =>
      commitImport(
        step.importId,
        workspaceId,
        typeDecisions(report, answers),
        monicaChoices(report, answers),
      )
    );
    setImporting(false);
    if (!data) {
      setRefused(importProblem(problem));
      return;
    }
    // It can have set the member's time zone, which the session carries.
    clearSessionCache();
    setStep({ ...data, at: "done" });
  };
  const back = (
    <Button onClick={startOver} type="button" variant="ghost">
      Choose another file
    </Button>
  );
  return (
    <>
      {step.at === "columns"
        ? (
          <>
            <StepTitle>What is in each column?</StepTitle>
            <p className="quiet mb-4">
              {step.name ?? "The file"} has {rowCount(step.preview.rowCount)}.
            </p>
            <Columns
              back={back}
              importId={step.importId}
              onFound={(report) => setStep({ ...step, at: "found", report })}
              preview={step.preview}
              workspaceId={workspaceId}
            />
          </>
        )
        : step.at === "found"
        ? (
          <Found
            back={back}
            busy={importing}
            button={landing as Ref<HTMLButtonElement>}
            file={step.name ?? "the file"}
            onImport={(answers) => void bringIn(step.report, answers)}
            problem={refused}
            report={step.report}
          />
        )
        : (
          <>
            <h2 ref={landing as Ref<HTMLHeadingElement>} tabIndex={-1}>
              {step.peopleCreated > 0
                ? `${peopleCount(step.peopleCreated)} imported`
                : "Nobody new in the file"}
            </h2>
            <p className="quiet">{notNewWords(step)}</p>
            <div className="form-actions mt-4">
              <a className={buttonVariants()} href="/app/people">
                See your people
              </a>
              <a
                className={buttonVariants({ variant: "outline" })}
                href={`/app/settings/import/${step.importId}`}
              >
                See the report
              </a>
              <Button onClick={startOver} variant="ghost">
                Import another file
              </Button>
            </div>
          </>
        )}
      <Dialog open={importing}>
        <DialogContent finalFocus={landing}>
          <DialogTitle>Importing…</DialogTitle>
          <DialogDescription>
            Keep this page open until it is done.
          </DialogDescription>
          <progress
            aria-label="Importing"
            className="mt-4 w-full accent-primary"
          />
        </DialogContent>
      </Dialog>
    </>
  );
}

/** A step replaces the one before it, so its title takes the focus. */
function StepTitle(props: { readonly children: ReactNode }) {
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => title.current?.focus(), []);
  return <h2 className="mb-2" ref={title} tabIndex={-1}>{props.children}</h2>;
}

/** What became of the people in the file who are not new. */
function notNewWords(
  { peopleReused, peopleSkippedDeleted }: Extract<Step, { at: "done" }>,
): string {
  const here = peopleReused === 0
    ? ""
    : `${peopleCount(peopleReused)} ${
      peopleReused === 1 ? "was" : "were"
    } here already.`;
  const gone = peopleSkippedDeleted === 0
    ? ""
    : `${peopleCount(peopleSkippedDeleted)} ${
      peopleSkippedDeleted === 1
        ? "was deleted here and stays"
        : "were deleted here and stay"
    } deleted.`;
  return `${here} ${gone}`.trim();
}

function ChooseFile(
  props: {
    readonly focus: boolean;
    readonly onChoose: (file: File | undefined) => void;
    readonly problem: ReactNode;
    readonly reading: string | undefined;
  },
) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const { focus, problem, reading } = props;
  useEffect(() => {
    if (focus) input.current?.focus();
  }, [focus]);
  return (
    <>
      <label className="file-drop" data-over={over || undefined}>
        <Icon path={fileIcon} />
        <b id={id} role="status">
          {reading ? `Reading ${reading}…` : "Choose a file, or drop it here"}
        </b>
        <span className="hint" id={`${id}-hint`}>
          From Monica (SQL or JSON), an address book (vCard), or a spreadsheet
          (CSV). Up to 500 people and 1.5 MB.
        </span>
        {/* It lies over the whole area, so a file can be dropped on it. */}
        <input
          accept=".sql,.json,.vcf,.vcard,.csv,application/sql,application/json,text/vcard,text/x-vcard,text/csv,text/plain"
          aria-describedby={`${id}-hint`}
          aria-label="Choose a file"
          onChange={({ currentTarget }) => {
            props.onChoose(currentTarget.files?.[0]);
            // The same file can be chosen again once it is mended.
            currentTarget.value = "";
          }}
          onDragEnter={() => setOver(true)}
          onDragLeave={() => setOver(false)}
          onDrop={() => setOver(false)}
          ref={input}
          type="file"
        />
      </label>
      {problem ? <p className="problem mt-4" role="alert">{problem}</p> : null}
    </>
  );
}

function Found(
  props: {
    readonly back: ReactNode;
    readonly busy: boolean;
    readonly button: Ref<HTMLButtonElement>;
    readonly file: string;
    readonly onImport: (answers: Answers) => void;
    readonly problem: string;
    readonly report: ImportReport;
  },
) {
  const { back, button, report } = props;
  const [answers, setAnswers] = useState(() => firstAnswers(report, ""));
  useEffect(() => {
    // The time zone the member chose, or else the one they are in.
    void resolveWorkspaceSession().then((resolved) => {
      const own = resolved.status === "ready"
        ? resolved.session.preferences?.timezone
        : undefined;
      const timezone = own ??
        Intl.DateTimeFormat().resolvedOptions().timeZone;
      setAnswers((now) => now.timezone ? now : { ...now, timezone });
    });
  }, []);
  const { contacts } = report.counts;
  const fresh = newPeople(report);
  const isEmpty = contacts === 0 &&
    reportLines(report, false).came.length === 0;
  const isReady = answered(report, answers);
  return (
    <>
      <StepTitle>
        {contacts === 0 ? "Nobody" : peopleCount(contacts)} in {props.file}
      </StepTitle>
      <div className="section">
        <ReportParts report={report} />
      </div>
      <Questions answers={answers} onAnswer={setAnswers} report={report} />
      {props.problem
        ? <p className="problem mb-4" role="alert">{props.problem}</p>
        : null}
      {isReady ? null : (
        <p className="hint mb-3">
          Answer what is still open above, then the file can come in.
        </p>
      )}
      <div className="form-actions">
        {isEmpty ? null : (
          <Button
            disabled={!isReady || props.busy}
            onClick={() => props.onImport(answers)}
            ref={button}
          >
            {fresh > 0 ? `Import ${peopleCount(fresh)}` : "Import anyway"}
          </Button>
        )}
        {back}
      </div>
    </>
  );
}

/** Mounts the page over the region `import/new.astro` drew. */
export function mountNewImport(
  root: ParentNode = document,
  search?: string,
): () => void {
  const container = root.querySelector<HTMLElement>(
    "[data-import-new-surface]",
  );
  if (!container) return () => undefined;
  const early = container.querySelector<HTMLInputElement>("input[type=file]");
  return mountIsland(
    container,
    IMPORT_NEW_ISLAND,
    <NewImport
      initialFile={early?.files?.[0]}
      {...(search === undefined ? {} : { search })}
    />,
  );
}
