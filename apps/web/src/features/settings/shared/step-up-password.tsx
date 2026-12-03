/**
 * The "Current password" field of a sensitive form, drawn only when the
 * server needs it (REL-137). Within three hours of signing in it is not drawn
 * at all; past that, or once the server asks, it is required. It is an
 * uncontrolled input like the form's other fields, so the field appearing
 * beside a typed confirmation leaves the confirmation as it was.
 */
export function StepUpPassword(props: { readonly required: boolean }) {
  if (!props.required) return null;
  return (
    <label>
      Current password<input
        autoComplete="current-password"
        maxLength={1024}
        name="password"
        required
        type="password"
      />
    </label>
  );
}
