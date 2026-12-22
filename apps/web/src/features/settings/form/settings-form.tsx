/**
 * Settings that are read, changed, and saved together: the profile, the
 * preferences, and a workspace's general settings.
 *
 * The browser validates the form. A field it or the server refuses is marked
 * and gets the focus, and what was typed always stays. While something is not
 * saved, leaving the page or switching the workspace asks first.
 */

import {
  type ReactNode,
  type SyntheticEvent,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { flushSync } from "react-dom";
import type {
  ApiResult,
  ProblemDetails,
} from "../../../../../../packages/contracts/generated/auth-client.ts";
import { Button } from "@/components/ui/button.tsx";
import { Failed, Loading } from "@/components/ui/states.tsx";
import { settle, useApi } from "../../../islands/core/index.ts";
import { resolveSettingsContext } from "../shared/context.ts";
import { useAddressedControl, useUnsavedGuard } from "../shared/hooks.ts";

const DISCARD_ON_SWITCH =
  "You have unsaved changes in this workspace. Discard them and switch workspaces?";
const UNSAVED = "Unsaved changes";
const SAVED = "Saved";

/** For a time zone the server does not know; it says so in its own terms. */
export const NO_SUCH_ZONE =
  "There is no such time zone. Choose one from the list.";

type Errors = Readonly<Record<string, string>>;
type Control = HTMLInputElement | HTMLSelectElement;

/** What the fields are drawn from: the values as loaded, and what was refused. */
export interface FieldsProps<V> {
  readonly errors: Errors;
  readonly values: V;
}

export interface SettingsFormProps<V> {
  /** Better words than the server's for what it refused, by the field's name. */
  readonly explain?: (problem: ProblemDetails) => Errors;
  readonly fields: (props: FieldsProps<V>) => ReactNode;
  /** How many lines stand in for the fields while they load. */
  readonly lines?: number;
  readonly load: (workspaceId: string) => Promise<ApiResult<V>>;
  /** Says what could not be shown. */
  readonly loadFailed: string;
  /** Runs once a save landed, with the form and what the server answered. */
  readonly onSaved?: (
    form: HTMLFormElement,
    value: unknown,
    workspaceId: string,
  ) => void;
  readonly save: (
    form: HTMLFormElement,
    workspaceId: string,
  ) => Promise<ApiResult<unknown>>;
  /** Says what was not saved, when the server gives no reason. */
  readonly saveFailed: string;
}

interface Loaded<V> {
  readonly values: V;
  readonly workspaceId: string;
}

export function SettingsForm<V>(props: SettingsFormProps<V>) {
  // The first `load` stays the one: a new function would be a new request.
  const [read] = useState(() => async (): Promise<ApiResult<Loaded<V>>> => {
    const context = await resolveSettingsContext();
    if (!context) throw new Error("No session answered.");
    const { workspaceId } = context;
    const loaded = await props.load(workspaceId);
    return loaded.ok
      ? { ok: true, value: { values: loaded.value, workspaceId } }
      : loaded;
  });
  const loaded = useApi(read);
  if (loaded.status === "loading") return <Loading lines={props.lines ?? 6} />;
  if (!loaded.data) {
    return <Failed onRetry={loaded.reload}>{props.loadFailed}</Failed>;
  }
  return <LoadedForm {...props} loaded={loaded.data} />;
}

/** The entries as the server has them, or would get them. */
function snapshot(form: HTMLFormElement): string {
  return JSON.stringify(Array.from(new FormData(form).entries()));
}

function named(target: EventTarget): target is Control {
  return (target instanceof HTMLInputElement ||
    target instanceof HTMLSelectElement) && target.name !== "";
}

function LoadedForm<V>(
  props: SettingsFormProps<V> & { readonly loaded: Loaded<V> },
) {
  const { values, workspaceId } = props.loaded;
  const form = useRef<HTMLFormElement>(null);
  const saved = useRef("");
  const [errors, setErrors] = useState<Errors>({});
  const [note, setNote] = useState("");
  const [problem, setProblem] = useState("");
  const [saving, setSaving] = useState(false);

  useLayoutEffect(() => {
    saved.current = snapshot(form.current!);
  }, []);
  useAddressedControl(true);

  const dirty = () =>
    form.current !== null && snapshot(form.current) !== saved.current;
  useUnsavedGuard({
    confirmMessage: DISCARD_ON_SWITCH,
    dirty,
    onDiscard: () => {
      saved.current = snapshot(form.current!);
      setNote("");
    },
  });

  const edited = (event: SyntheticEvent<HTMLFormElement>) => {
    const control = event.target;
    if (named(control)) {
      control.setCustomValidity("");
      if (control.validity.valid) control.removeAttribute("aria-invalid");
      if (control.name in errors) {
        const { [control.name]: _fixed, ...rest } = errors;
        setErrors(rest);
      }
    }
    setNote(dirty() ? UNSAVED : "");
  };

  /** Marks the fields the server refused; the browser holds them until edited. */
  const refuse = (element: HTMLFormElement, refused: Errors) => {
    const controls = Array.from(element.elements).filter(named).filter((
      { name },
    ) => name in refused);
    flushSync(() =>
      setErrors(Object.fromEntries(
        controls.map(({ name }) => [name, refused[name]!]),
      ))
    );
    for (const control of controls) {
      control.setCustomValidity(refused[control.name]!);
      control.setAttribute("aria-invalid", "true");
    }
    controls[0]?.focus();
    return controls.length > 0;
  };

  const submit = async (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    const element = event.currentTarget;
    if (saving) return;
    const sent = snapshot(element);
    setProblem("");
    setSaving(true);
    const answer = await settle(() => props.save(element, workspaceId));
    setSaving(false);
    if (answer.status === "ready") {
      saved.current = sent;
      setNote(dirty() ? UNSAVED : SAVED);
      props.onSaved?.(element, answer.data, workspaceId);
      return;
    }
    const { problem } = answer;
    if (
      !problem ||
      !refuse(element, { ...problem.errors, ...props.explain?.(problem) })
    ) setProblem(problem?.detail ?? props.saveFailed);
  };

  return (
    <form
      className="form"
      method="post"
      onInput={edited}
      onInvalidCapture={(event) =>
        (event.target as Element).setAttribute("aria-invalid", "true")}
      onSubmit={(event) => void submit(event)}
      ref={form}
    >
      {props.fields({ errors, values })}
      {problem ? <p className="problem" role="alert">{problem}</p> : null}
      <div className="form-actions">
        <Button
          aria-busy={saving}
          disabled={saving}
          focusableWhenDisabled
          type="submit"
        >
          Save
        </Button>
        <p className="quiet small" role="status">{note}</p>
      </div>
    </form>
  );
}

/**
 * One field: its name, the control, then what helps to fill it in, and what
 * the server refused. The control takes `noted(id)`.
 */
export function Field(
  props: {
    readonly children: ReactNode;
    readonly error?: string | undefined;
    readonly hint?: string | undefined;
    readonly id: string;
    readonly label: string;
  },
) {
  return (
    <div className="settings-field">
      <label htmlFor={props.id}>{props.label}</label>
      {props.children}
      <p className="hint" hidden={!props.hint} id={`${props.id}-hint`}>
        {props.hint}
      </p>
      <p
        className="field-problem"
        hidden={!props.error}
        id={`${props.id}-problem`}
      >
        {props.error}
      </p>
    </div>
  );
}

/** Ties a control to its `Field`. */
export function noted(id: string) {
  return { "aria-describedby": `${id}-problem ${id}-hint`, id };
}
