/**
 * The legal review (GAP-033): the document a member must accept before they go
 * on, as one island over the page `pages/app/compliance.astro` drew.
 *
 * Accept waits for the tick. After an acceptance, and when the server says
 * the document is no longer the current one, what is required is read again;
 * once nothing is, the review goes on to the path it was asked for. "Not now"
 * signs out and follows only the destination the server names.
 */

import { useEffect, useEffectEvent, useRef, useState } from "react";
import {
  acceptLegalDocument,
  getLegalRequirements,
  type LegalDocument,
  signOut,
} from "../../../../../packages/contracts/generated/auth-client.ts";
import { Button } from "@/components/ui/button.tsx";
import { Failed, Loading } from "@/components/ui/states.tsx";
import { mountIsland, settle, useApi } from "../../islands/core/index.ts";
import {
  clearSessionCache,
  readActiveWorkspace,
} from "../../lib/workspace-context.ts";
import { browserNavigate, type Navigate } from "../settings/shared/context.ts";
import { useSettled } from "../settings/shared/hooks.ts";
import { documentTitle, safeNext } from "./compliance.ts";

export const COMPLIANCE_ISLAND = "compliance-review";

/** Why a document is shown, when it follows one that was just answered. */
interface Follows {
  readonly why?: string;
}

function Review(
  props: {
    readonly document: LegalDocument;
    readonly follows: Follows | undefined;
    readonly navigate: Navigate;
    readonly onAnswered: (follows: Follows) => void;
  },
) {
  const { document, follows, navigate, onAnswered } = props;
  const [ticked, setTicked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState(follows?.why);
  const title = useRef<HTMLHeadingElement>(null);

  const takeFocus = useEffectEvent(() => {
    if (follows) title.current?.focus();
  });
  useEffect(() => takeFocus(), []);

  const accept = async () => {
    setBusy(true);
    setProblem(undefined);
    const answer = await settle(() =>
      acceptLegalDocument(document.id, readActiveWorkspace())
    );
    if (answer.status === "ready") return onAnswered({});
    if (answer.problem?.status === 409) {
      return onAnswered({
        why: "There is a newer version. Please read this one.",
      });
    }
    setBusy(false);
    setProblem("That wasn’t saved. Try again.");
  };

  const leave = async () => {
    setBusy(true);
    setProblem(undefined);
    const answer = await settle(() => signOut());
    setBusy(false);
    if (!answer.data) {
      setProblem("That didn’t work, so you are still signed in. Try again.");
      return;
    }
    clearSessionCache();
    navigate(answer.data.next);
  };

  return (
    <section className="legal-review">
      {problem ? <p className="problem" role="alert">{problem}</p> : null}
      <h2 ref={title} tabIndex={-1}>{documentTitle(document)}</h2>
      <p className="quiet small">Version {document.version}</p>
      <article className="legal-text" data-compliance-content="">
        {document.content}
      </article>
      <label>
        <input
          checked={ticked}
          onChange={(event) => setTicked(event.currentTarget.checked)}
          type="checkbox"
        />
        I have read this and accept it
      </label>
      <div className="form-actions">
        <Button disabled={!ticked || busy} onClick={() => void accept()}>
          Accept and continue
        </Button>
        <Button disabled={busy} onClick={() => void leave()} variant="ghost">
          Not now
        </Button>
      </div>
      <p className="hint">“Not now” signs you out. Nothing is deleted.</p>
    </section>
  );
}

export function ComplianceReview(
  props: { readonly navigate: Navigate; readonly onSettled?: () => void },
) {
  const { navigate } = props;
  const [read] = useState(() => () =>
    getLegalRequirements(readActiveWorkspace())
  );
  const { data, reload, status } = useApi(read);
  const [follows, setFollows] = useState<Follows>();
  const document = data?.documents[0];
  const done = data !== undefined && !document;

  useSettled(status !== "loading", props.onSettled);
  const goOn = useEffectEvent(() => {
    // The session as the browser remembers it still asks for the review, and
    // the next page would send the member back here.
    clearSessionCache();
    navigate(safeNext(globalThis.location.search));
  });
  useEffect(() => {
    if (done) goOn();
  }, [done]);

  return (
    <>
      <header className="page-head">
        <div>
          <h1>Before you go on</h1>
          {document ? <p>Please read this and accept it.</p> : null}
        </div>
      </header>
      {document
        ? (
          <Review
            document={document}
            follows={follows}
            navigate={navigate}
            onAnswered={(answered) => {
              setFollows(answered);
              reload();
            }}
          />
        )
        : status === "loading" || done
        ? <Loading lines={6} />
        : (
          <Failed onRetry={reload}>
            What you need to accept couldn’t be loaded.
          </Failed>
        )}
    </>
  );
}

/**
 * Mounts the review over the page `compliance.astro` drew and resolves, once
 * its first read has settled, with the function that unmounts it.
 */
export function mountCompliance(
  root: ParentNode = document,
  navigate: Navigate = browserNavigate,
): Promise<() => void> {
  const container = root.querySelector<HTMLElement>("[data-compliance-page]");
  if (!container) return Promise.resolve(() => undefined);
  return new Promise((resolve) => {
    const unmount = mountIsland(
      container,
      COMPLIANCE_ISLAND,
      <ComplianceReview
        navigate={navigate}
        onSettled={() => resolve(unmount)}
      />,
    );
  });
}
