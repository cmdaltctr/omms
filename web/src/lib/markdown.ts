import DOMPurify, { type Config as DOMPurifyConfig } from "dompurify";
import { marked } from "marked";

marked.setOptions({
  gfm: true,
  breaks: true,
});

export const MARKDOWN_SANITIZE_CONFIG: DOMPurifyConfig = {
  ALLOWED_TAGS: [
    "p",
    "br",
    "strong",
    "b",
    "em",
    "i",
    "code",
    "pre",
    "blockquote",
    "ul",
    "ol",
    "li",
    "h1",
    "h2",
    "h3",
    "h4",
    "h5",
    "h6",
    "a",
    "hr",
    "table",
    "thead",
    "tbody",
    "tr",
    "th",
    "td",
    "del",
    "s",
    "sup",
    "sub",
    "span",
  ],
  ALLOWED_ATTR: ["href", "title", "target", "rel", "class", "colspan", "rowspan", "align"],
  FORBID_TAGS: [
    "style",
    "form",
    "input",
    "button",
    "textarea",
    "select",
    "img",
    "svg",
    "math",
    "script",
    "iframe",
    "object",
    "embed",
  ],
  FORBID_ATTR: ["style"],
  ALLOW_DATA_ATTR: false,
};

export function renderMarkdown(markdown: string): string {
  const html = marked.parse(markdown, { async: false }) as string;
  return DOMPurify.sanitize(html, MARKDOWN_SANITIZE_CONFIG);
}
