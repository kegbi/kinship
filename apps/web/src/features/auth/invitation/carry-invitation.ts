/**
 * Whoever was invited may take the other way in after all: the link under the
 * form, "Sign in" or "Create an account", hands the invitation on. It is put
 * in the address only as the link is followed, so the page never holds it.
 */
export function carryInvitation(
  mark: string,
  navigate: (path: string) => void = (path) => globalThis.location.assign(path),
): void {
  const link = document.querySelector<HTMLAnchorElement>(".sign-other > a");
  link?.addEventListener("click", (event) => {
    event.preventDefault();
    navigate(`${link.getAttribute("href")}#${mark}`);
  });
}
