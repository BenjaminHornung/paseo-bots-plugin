import { convert } from "html-to-text";

export const bodyLimit = 32_000;

export function visibleMailText(html: string) {
  return convert(html, {
    wordwrap: false,
    selectors: [{ selector: "a", options: { ignoreHref: true } }, { selector: "img", format: "skip" }],
  });
}
