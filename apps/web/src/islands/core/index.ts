/**
 * The island kit (ADR 0006, GAP-026): what every React island builds on.
 *
 * - `useApi`, `useLatestRequest`, and `settle` call the generated client and
 *   answer `{ status, data?, problem? }`, aborting on unmount and dropping
 *   stale answers.
 * - `useSaveOnce` saves something new exactly once, also when an answer is lost.
 * - `useContractForm` is react-hook-form over a contract schema, with
 *   `applyProblem` for a refused submission.
 * - `useMember` answers who is reading, from the session the page has.
 * - `takeFocus` is the `ref` of a field that was just asked for.
 * - `useDocumentEvent` and `useWindowEvents` listen to what other surfaces say.
 * - `toast` writes to the application's one toast region.
 * - `mountIsland` and `IslandRoot` mount an island and mark it ready.
 * - `LoadMore` is GAP-023's paging control.
 */

export {
  type ApiCall,
  type ApiState,
  type ApiStatus,
  MAYBE_DONE,
  settle,
  type Settled,
  useApi,
  useLatestRequest,
} from "./api.ts";
export {
  type ContractForm,
  type ContractFormOptions,
  type ContractIssue,
  problemFieldName,
  useContractForm,
} from "./contract-form.ts";
export { useDocumentEvent, useWindowEvents } from "./document-event.ts";
export { LOADING_LABEL, LoadMore } from "./load-more.tsx";
export { useMember } from "./member.ts";
export { IslandRoot, mountIsland } from "./mount.tsx";
export { type SaveOnce, UNSURE, useSaveOnce } from "./save-once.ts";
export { takeFocus } from "./take-focus.ts";
export { toast, type ToastTone } from "./toast.ts";
