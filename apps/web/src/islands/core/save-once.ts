/**
 * Saving something new exactly once.
 *
 * What is sent is frozen together with its request key. A refusal releases
 * the form: the next save sends what it says then, under a new key. When
 * nothing came back, nobody knows whether it was saved, so the form stays
 * locked and the next save sends the very same thing again; the server
 * recognises the key and answers with the first one.
 */

import { useRef, useState } from "react";
import { type ApiCall, settle } from "./api.ts";

export const UNSURE =
  "The connection dropped before the answer came. Try again; it won’t be saved twice.";

export interface SaveOnce<T> {
  /** On its way now. */
  readonly busy: boolean;
  /** On its way, or waiting to be sent again as it is. */
  readonly locked: boolean;
  readonly problem: string;
  /** Sends it, and answers what was saved, or nothing when it was not. */
  readonly save: (
    call: (requestId: string) => ApiCall<T>,
  ) => Promise<T | undefined>;
}

export function useSaveOnce<T>(): SaveOnce<T> {
  const [state, setState] = useState({
    busy: false,
    locked: false,
    problem: "",
  });
  const frozen = useRef<ApiCall<T> | undefined>(undefined);
  const running = useRef(false);
  const save: SaveOnce<T>["save"] = async (call) => {
    if (running.current) return undefined;
    running.current = true;
    frozen.current ??= call(crypto.randomUUID());
    setState({ busy: true, locked: true, problem: "" });
    const answer = await settle(frozen.current);
    running.current = false;
    if (answer.status === "ready") {
      frozen.current = undefined;
      setState({ busy: false, locked: false, problem: "" });
      return answer.data;
    }
    const refused = answer.problem && answer.problem.status < 500
      ? answer.problem
      : undefined;
    if (refused) frozen.current = undefined;
    setState({
      busy: false,
      locked: !refused,
      problem: refused?.detail ?? UNSURE,
    });
    return undefined;
  };
  return { ...state, save };
}
