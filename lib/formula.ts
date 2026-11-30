// Cuts a piece of booklet text into plain text, subscripts and superscripts. Formulas are
// written with _ and ^ (the rule is in content/resources/README.md); the page draws them.
// Pure: no React here, so that the rule can be tested on its own.

export type FormulaPart =
  | { type: "text"; text: string }
  | { type: "sub" | "sup"; parts: FormulaPart[] };

// A word before "_" that is a function, not the name of a variable in a program: log_b.
const FUNCTIONS = new Set(["log", "lim", "max", "min", "sup", "inf"]);

const LETTER = /\p{L}/u;
// ∞ counts as a letter in a subscript or superscript: V_∞, p_∞, ∫_0^∞ need no braces.
const LETTER_OR_DIGIT = /[\p{L}\p{N}∞]/u;
const WORD_OR_UNDERSCORE = /[\p{L}\p{N}∞_]/u;

// The index of the "}" or ")" that closes the group opened at `open`, or -1.
function closing(text: string, open: number): number {
  const opener = text[open];
  const closer = opener === "{" ? "}" : ")";
  let depth = 0;
  for (let at = open; at < text.length; at += 1) {
    if (text[at] === opener) depth += 1;
    else if (text[at] === closer) {
      depth -= 1;
      if (depth === 0) return at;
    }
  }
  return -1;
}

function runEnd(text: string, from: number, pattern: RegExp): number {
  let at = from;
  while (at < text.length && pattern.test(text[at])) at += 1;
  return at;
}

function isIdentifier(text: string, underscore: number, after: string): boolean {
  let start = underscore;
  while (start > 0 && LETTER.test(text[start - 1])) start -= 1;
  const before = text.slice(start, underscore);
  return (
    before.length >= 2 &&
    /^\p{Ll}+$/u.test(before) &&
    !FUNCTIONS.has(before) &&
    /^\p{Ll}{2}/u.test(after)
  );
}

// Tries to read the argument of the "_" or "^" at `at`. Gives the parts to draw and the
// index after the argument, or null when the sign is to be left as written.
function argument(text: string, at: number): { parts: FormulaPart[]; end: number; skipTo?: number } | null {
  const sign = text[at];
  const next = at + 1;
  const first = text[next];
  if (first === undefined) return null;

  if (first === "{") {
    const close = closing(text, next);
    if (close < 0 || close === next + 1) return null;
    return { parts: parseFormula(text.slice(next + 1, close)), end: close + 1 };
  }

  if (sign === "_") {
    const end = runEnd(text, next, LETTER_OR_DIGIT);
    if (end === next) return null;
    const run = text.slice(next, end);
    if (text[end] === "_" || isIdentifier(text, at, run)) {
      // Not a formula: the whole name stays as it is, so that no later "_" in it is drawn.
      return { parts: [], end: next, skipTo: runEnd(text, next, WORD_OR_UNDERSCORE) };
    }
    return { parts: [{ type: "text", text: run }], end };
  }

  if (first === "(") {
    const close = closing(text, next);
    if (close < 0) return null;
    return { parts: parseFormula(text.slice(next, close + 1)), end: close + 1 };
  }
  const number = /^-?\d+/.exec(text.slice(next));
  if (number) return { parts: [{ type: "text", text: number[0] }], end: next + number[0].length };
  if (first === "∞") return { parts: [{ type: "text", text: first }], end: next + 1 };
  if (LETTER.test(first) && !(text[next + 1] !== undefined && LETTER.test(text[next + 1]))) {
    return { parts: [{ type: "text", text: first }], end: next + 1 };
  }
  return null;
}

export function parseFormula(text: string): FormulaPart[] {
  const parts: FormulaPart[] = [];
  let plain = "";
  const push = (piece: string) => {
    plain += piece;
  };
  const flush = () => {
    if (plain) parts.push({ type: "text", text: plain });
    plain = "";
  };

  let at = 0;
  while (at < text.length) {
    const char = text[at];
    // A base is needed: the sign at the start or after a space is only a character.
    if ((char === "_" || char === "^") && at > 0 && !/\s/.test(text[at - 1]) && text[at - 1] !== char) {
      const found = argument(text, at);
      if (found) {
        if (found.skipTo !== undefined) {
          push(text.slice(at, found.skipTo));
          at = found.skipTo;
        } else {
          flush();
          parts.push({ type: char === "_" ? "sub" : "sup", parts: found.parts });
          at = found.end;
        }
        continue;
      }
    }
    push(char);
    at += 1;
  }
  flush();
  return parts;
}
