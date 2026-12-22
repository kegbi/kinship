/** Words of any length: the first lines, and the rest when they are asked for. */

import { useLayoutEffect, useRef, useState } from "react";

export function LongText(
  props: { readonly children: string; readonly className?: string },
) {
  const text = useRef<HTMLParagraphElement>(null);
  const [cut, setCut] = useState(false);
  const [open, setOpen] = useState(false);
  useLayoutEffect(() => {
    const element = text.current;
    if (element && !open) {
      setCut(element.scrollHeight > element.clientHeight + 1);
    }
  }, [open, props.children]);
  return (
    <>
      <p
        className={props.className
          ? `long-text ${props.className}`
          : "long-text"}
        data-open={open || undefined}
        ref={text}
      >
        {props.children}
      </p>
      {cut || open
        ? (
          <button
            aria-expanded={open}
            className="text-link small"
            onClick={() => setOpen(!open)}
            type="button"
          >
            {open ? "Show less" : "Show more"}
          </button>
        )
        : null}
    </>
  );
}
