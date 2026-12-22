import { resolveUrl } from "./api";
import { paintBackground } from "./backgrounds";
import { el } from "./card";

/** Foto de perfil: a do Discord ou um fundo/cor com a inicial do nome. */
export function avatarElement(user: { name: string; avatar: string }, custom: string | null, className = "avatar") {
  if (!custom) {
    const img = el("img", { class: className, src: resolveUrl(user.avatar), alt: "" });
    img.addEventListener("error", () => img.replaceWith(avatarElement(user, "preset:nebulosa", className)));
    return img;
  }
  return paintBackground(
    el("span", { class: `${className} avatar--custom`, ariaHidden: "true" }, (user.name.trim()[0] ?? "?").toUpperCase()),
    custom,
  );
}
