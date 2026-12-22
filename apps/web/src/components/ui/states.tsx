/** The states a surface can be in while its content is not there. */

import type { ReactNode } from "react";
import { Button } from "./button.tsx";
import { skeletonVariants } from "./variants.ts";

const WIDTHS = ["line", "line-80", "line-60"] as const;

/** Lines that hold the place of what is loading; read out as "Loading". */
export function Loading(props: { readonly lines?: number }) {
  return (
    <div aria-label="Loading" className="skeleton-lines" role="status">
      {Array.from({ length: props.lines ?? 3 }, (_, index) => (
        <span
          className={skeletonVariants({ shape: WIDTHS[index % 3]! })}
          data-slot="skeleton"
          key={index}
        />
      ))}
    </div>
  );
}

/** What did not work, in a sentence, and the way to try it again. */
export function Failed(
  props: { readonly children: ReactNode; readonly onRetry?: () => void },
) {
  return (
    <div className="problem failed" role="alert">
      <p>{props.children}</p>
      {props.onRetry
        ? (
          <Button onClick={props.onRetry} size="small" variant="outline">
            Try again
          </Button>
        )
        : null}
    </div>
  );
}
