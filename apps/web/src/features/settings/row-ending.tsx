import { type ReactNode, useState } from "react";
import { ConfirmDialog } from "@/components/ui/confirm-dialog.tsx";
import { Menu, MenuItem } from "@/components/ui/menu.tsx";
import type { MenuPart } from "../../components/ui/on-demand-menu.tsx";

export interface RowEndingProps extends MenuPart {
  /** Names the act: "Revoke". */
  readonly act: string;
  /** Says what stops with it, and what stays. */
  readonly children: ReactNode;
  /** What the row is about. */
  readonly name: string;
  /** Ends it, and answers why it did not. */
  readonly onEnd: () => Promise<string | undefined>;
}

/** The menu of a row that can be ended, and the question before it is. */
export function RowEnding(props: RowEndingProps) {
  const { act, name } = props;
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | undefined>();
  const end = async () => {
    setBusy(true);
    setProblem(undefined);
    const refused = await props.onEnd();
    setBusy(false);
    setProblem(refused);
    if (!refused) setAsking(false);
  };
  return (
    <>
      <Menu
        disabled={props.disabled === true}
        label={`More for ${name}`}
        trigger={props.trigger}
      >
        <MenuItem
          onSelect={() => {
            setProblem(undefined);
            setAsking(true);
          }}
          tone="danger"
        >
          {act}
        </MenuItem>
      </Menu>
      <ConfirmDialog
        busy={busy}
        confirmLabel={act}
        onCancel={() => setAsking(false)}
        onConfirm={() => void end()}
        open={asking}
        problem={problem}
        title={`${act} ${name}?`}
      >
        {props.children}
      </ConfirmDialog>
    </>
  );
}
