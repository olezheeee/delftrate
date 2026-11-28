"use client";

import { useState, useTransition } from "react";
import { setProfessorHidden } from "./actions";
import styles from "./HideSwitch.module.css";

export function HideSwitch({ professorId, hidden }: { professorId: string; hidden: boolean }) {
  const [on, setOn] = useState(hidden);
  // The page is refreshed after every change, also one made by another admin in the meantime:
  // the stored state from the server then wins over what this switch remembered.
  const [seen, setSeen] = useState(hidden);
  if (hidden !== seen) {
    setSeen(hidden);
    setOn(hidden);
  }
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function toggle() {
    const next = !on;
    setError(null);
    startTransition(async () => {
      // A thrown action (no network, the session ended) would otherwise replace the whole page
      // with the error screen.
      try {
        const result = await setProfessorHidden({ professorId, hidden: next });
        if (result.ok) setOn(next);
        else setError(result.error);
      } catch {
        setError("The change could not be saved. Reload the page and try again.");
      }
    });
  }

  return (
    <span className={styles.wrap}>
      <button
        type="button"
        role="switch"
        aria-checked={on}
        className={styles.switch}
        disabled={pending}
        onClick={toggle}
      >
        <span className={styles.track} aria-hidden="true">
          <span className={styles.thumb} />
        </span>
        <span>{pending ? "Saving…" : "Hidden from students"}</span>
      </button>
      {error ? (
        <span role="alert" className={styles.error}>
          {error}
        </span>
      ) : null}
    </span>
  );
}
