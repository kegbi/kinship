/**
 * The box that finishes a task, wherever the task stands. It answers at once,
 * and goes back, saying why, when the change did not go through.
 */

import { useState } from "react";
import {
  setTaskCompletion,
  type Task,
} from "../../../../../packages/contracts/generated/auth-client.ts";
import { settle, toast } from "../../islands/core/index.ts";

export interface TaskTickProps {
  readonly disabled?: boolean;
  readonly done: boolean;
  readonly id: string;
  /** The task as the server saved it. */
  readonly onChange: (task: Task) => void;
  readonly title: string;
  readonly workspaceId: string;
}

export function TaskTick(props: TaskTickProps) {
  const [moving, setMoving] = useState<boolean | undefined>();
  const change = async (completed: boolean): Promise<void> => {
    if (moving !== undefined) return;
    setMoving(completed);
    const answer = await settle(() =>
      setTaskCompletion(props.id, completed, props.workspaceId)
    );
    setMoving(undefined);
    if (answer.status === "ready") return props.onChange(answer.data!.task);
    toast(
      answer.problem?.detail ??
        "That didn’t go through. Check your connection and try again.",
      "error",
    );
  };
  return (
    <input
      aria-label={`Done: ${props.title}`}
      checked={moving ?? props.done}
      disabled={props.disabled === true}
      onChange={(event) => void change(event.currentTarget.checked)}
      type="checkbox"
    />
  );
}
