import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

// A screen drawn once to static HTML, in Node: enough to see what it says and which buttons it has. How the screens
// look and how their buttons work in a real client is tested there (NOTES.md).

export interface Drawn {
  html: string;
  /** What a person reads: the text without its tags, with one space between the pieces. */
  words: string;
  /** The buttons that can be pressed, in order. */
  buttons: string[];
}

const ENTITIES: Record<string, string> = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#x27;": "'" };

function textOf(html: string): string {
  return html
    .replace(/<[^>]+>/g, " ")
    .replace(/&(?:amp|lt|gt|quot|#x27);/g, (entity) => ENTITIES[entity]!)
    .replace(/\s+/g, " ")
    .trim();
}

export function draw(screen: ReactElement): Drawn {
  const html = renderToStaticMarkup(screen);
  const buttons = [...html.matchAll(/<button([^>]*)>(.*?)<\/button>/gs)].filter(([, attributes]) => !/\sdisabled=/.test(attributes!)).map(([, , label]) => textOf(label!));
  return { html, words: textOf(html), buttons };
}

/** For a screen's handlers that a test doesn't expect to be called. */
export const unused = (): void => {
  throw new Error("Nothing was pressed.");
};
