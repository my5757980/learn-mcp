/**
 * How a status line reads: plain news, a refusal, or a success. Colour is never the only sign. It has
 * a module of its own, without JSX, so the server's type check can read the screens' state types
 * (test/helpers/screen-types.ts).
 */
export type Tone = "info" | "error" | "success";
