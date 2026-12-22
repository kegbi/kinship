/** One of `lib/icons.ts`. The words beside it, or the control's name, say what it means. */
export function Icon(
  props: { readonly className?: string; readonly path: string },
) {
  return (
    <svg
      aria-hidden="true"
      className={props.className ? `icon ${props.className}` : "icon"}
      dangerouslySetInnerHTML={{ __html: props.path }}
      focusable="false"
      viewBox="0 0 24 24"
    />
  );
}
