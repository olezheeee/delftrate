"use client";

import { useRef, useState } from "react";
import styles from "./Leaderboards.module.css";

const COPIED = "Copied. Paste it in your group chat.";
const FAILED = "Could not copy. Select the rows and copy them by hand.";

// The copy command works only on selected text in the page, so the text goes in a textarea
// out of sight for a moment. Returns whether the browser says it copied.
function copyWithCommand(text: string): boolean {
  const area = document.createElement("textarea");
  area.value = text;
  area.setAttribute("readonly", "");
  area.style.position = "fixed";
  area.style.top = "0";
  area.style.left = "-9999px";
  area.style.opacity = "0";
  // 16px, so Safari on an iPhone does not zoom in on it.
  area.style.fontSize = "16px";
  document.body.appendChild(area);
  const focused = document.activeElement;
  area.select();
  // Safari on an iPhone needs the range as well.
  area.setSelectionRange(0, text.length);
  let copied = false;
  try {
    copied = document.execCommand("copy");
  } catch {
    copied = false;
  }
  area.remove();
  // Back to the share button, so keyboard focus is not lost.
  if (focused instanceof HTMLElement) focused.focus();
  return copied;
}

// Copies the text of a board. The message sits in a live region so a screen reader says it.
export function ShareButton({ title, text }: { title: string; text: string }) {
  const [message, setMessage] = useState("");
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  function show(next: string) {
    setMessage(next);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setMessage(""), 4000);
  }

  async function copy() {
    // The clipboard API exists only on a secure page (https or localhost). Over plain http,
    // as on a phone that opens the dev server by its address, the share sheet is used, or
    // else the old copy command.
    if (!navigator.clipboard) {
      if (navigator.share) {
        try {
          await navigator.share({ title: `${title} on DelftRate`, text });
        } catch (error) {
          // Closing the share sheet is not a failure.
          if (!(error instanceof DOMException && error.name === "AbortError")) {
            show("Could not share. Select the rows and copy them by hand.");
          }
        }
        return;
      }
      show(copyWithCommand(text) ? COPIED : FAILED);
      return;
    }
    try {
      await navigator.clipboard.writeText(text);
      show(COPIED);
    } catch {
      show(FAILED);
    }
  }

  return (
    <span className={styles.shareWrap}>
      <button type="button" className={styles.share} onClick={copy} aria-label={`Share the ${title} board`}>
        <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
          <path d="M8 10V2M5 5l3-3 3 3M3 9v4h10V9" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        Share
      </button>
      <span className={styles.message} aria-live="polite">
        {message}
      </span>
    </span>
  );
}
