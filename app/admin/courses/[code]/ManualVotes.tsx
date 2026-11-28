"use client";

import { useId, useState, useTransition } from "react";
import { MAX_COUNT, MAX_VALUE, manualTotal } from "@/lib/admin/manual-votes";
import { setManualVotes } from "./actions";
import styles from "./ManualVotes.module.css";

type Props = {
  courseId: string;
  professorId: string | null;
  criterion: string;
  label: string;
  /** [value, count] pairs stored in the database. */
  initial: Array<[number, number]>;
};

const VALUES = Array.from({ length: MAX_VALUE + 1 }, (_, i) => i);

export function ManualVotes({ courseId, professorId, criterion, label, initial }: Props) {
  const id = useId();
  const [stored, setStored] = useState<Map<number, number>>(() => new Map(initial));
  // The page is refreshed after every change, also one made by another admin in the meantime:
  // the counts from the server then win over what this editor remembered.
  const initialKey = JSON.stringify(initial);
  const [seen, setSeen] = useState(initialKey);
  if (initialKey !== seen) {
    setSeen(initialKey);
    setStored(new Map(initial));
  }
  const [value, setValue] = useState(5);
  // The unsaved slider position for the selected value. Switching to another value drops it,
  // so the slider always shows the stored count of a value it has just switched to.
  const [draft, setDraft] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const storedCount = stored.get(value) ?? 0;
  const count = draft ?? storedCount;
  const dirty = count !== storedCount;

  function save() {
    const saving = { value, count };
    setError(null);
    startTransition(async () => {
      // A thrown action (no network, the session ended) would otherwise replace the whole page
      // with the error screen; the unsaved position stays so it can be saved again.
      try {
        const result = await setManualVotes({
          courseId,
          professorId,
          criterion,
          value: saving.value,
          count: saving.count,
        });
        if (result.ok) {
          setStored((prev) => new Map(prev).set(saving.value, saving.count));
          setDraft(null);
        } else {
          setError(result.error);
        }
      } catch {
        setError("The votes could not be saved. Reload the page and try again.");
      }
    });
  }

  return (
    <div className={styles.editor}>
      <div className={styles.head}>
        <span className={styles.label}>Manual votes · {label}</span>
        <span className={styles.total}>
          Manual votes for this criterion: <strong>{manualTotal(stored)}</strong>
        </span>
      </div>

      <div className={styles.values} role="group" aria-label={`Value of the manual votes for ${label}`}>
        {VALUES.map((v) => {
          const has = (stored.get(v) ?? 0) > 0;
          return (
            <button
              key={v}
              type="button"
              className={`${styles.value} ${has ? styles.has : ""}`}
              aria-pressed={v === value}
              aria-label={has ? `${v}, has ${stored.get(v)} votes` : `${v}`}
              disabled={pending}
              onClick={() => {
                setValue(v);
                setDraft(null);
                setError(null);
              }}
            >
              {v}
            </button>
          );
        })}
      </div>

      <div className={styles.slider}>
        <label htmlFor={`${id}-count`}>Votes of value {value}</label>
        <input
          id={`${id}-count`}
          type="range"
          min={0}
          max={MAX_COUNT}
          step={1}
          value={count}
          disabled={pending}
          onChange={(e) => setDraft(Number(e.target.value))}
        />
        <output htmlFor={`${id}-count`} className={styles.number}>
          {count}
        </output>
        <button type="button" className={styles.save} disabled={!dirty || pending} onClick={save}>
          {pending ? "Saving…" : "Save"}
        </button>
      </div>

      {error ? (
        <p role="alert" className={styles.error}>
          {error}
        </p>
      ) : null}
    </div>
  );
}
