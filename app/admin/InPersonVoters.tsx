"use client";

import { useId, useState, useTransition } from "react";
import { MAX_IN_PERSON, clampInPerson } from "@/lib/admin/in-person";
import { setInPersonVoters } from "./in-person-actions";
import styles from "./InPersonVoters.module.css";

const fmt = new Intl.NumberFormat("en");

// The number of students who voted in person, set with a slider (or typed, for an exact number).
// `registered` is the number of accounts, to show what the home page will say.
export function InPersonVoters({ initial, registered }: { initial: number; registered: number }) {
  const id = useId();
  const [stored, setStored] = useState(initial);
  const [count, setCount] = useState(initial);
  // What the number field shows while it is being typed in: it may be empty, and it is not
  // rewritten on every key. Null: the field shows the count.
  const [typed, setTyped] = useState<string | null>(null);
  // The page is refreshed after a save, also one made by another admin: the number from the
  // server then replaces what this slider remembered, unless the admin is moving it.
  const [seen, setSeen] = useState(initial);
  if (initial !== seen) {
    setSeen(initial);
    if (count === stored) setCount(initial);
    setStored(initial);
  }
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const changed = count !== stored;

  function save() {
    const saving = count;
    setError(null);
    startTransition(async () => {
      try {
        const result = await setInPersonVoters({ expectedCount: stored, count: saving });
        if (result.ok) {
          setStored(saving);
          return;
        }
        if (typeof result.current === "number") setStored(result.current);
        // Another admin stored the very number this one wanted: nothing is left to save.
        if (result.current !== saving) setError(result.error);
      } catch {
        setError("The number could not be saved. Reload the page and try again.");
      }
    });
  }

  return (
    <div className={styles.editor}>
      <div className={styles.row}>
        <label htmlFor={`${id}-range`} className={styles.label}>
          Students who voted in person
        </label>
        <input
          id={`${id}-range`}
          className={styles.range}
          type="range"
          min={0}
          max={MAX_IN_PERSON}
          step={1}
          value={count}
          disabled={pending}
          onChange={(e) => {
            setTyped(null);
            setCount(clampInPerson(Number(e.target.value)));
          }}
        />
        <input
          className={styles.number}
          type="number"
          inputMode="numeric"
          min={0}
          max={MAX_IN_PERSON}
          step={1}
          value={typed ?? count}
          disabled={pending}
          aria-label="Students who voted in person, as a number"
          onChange={(e) => {
            const text = e.target.value;
            setTyped(text);
            // An emptied field, or text that is not a number, keeps the count: it must not
            // become 0 and be saved as that.
            if (text.trim() !== "" && Number.isFinite(Number(text))) {
              setCount(clampInPerson(Number(text)));
            }
          }}
          onBlur={() => setTyped(null)}
        />
      </div>
      <p className={styles.sum}>
        {fmt.format(registered)} registered + {fmt.format(count)} in person ={" "}
        <strong>{fmt.format(registered + count)}</strong> students on the home page
        {changed ? (
          <span className={styles.unsaved}> · not saved yet (stored now: {fmt.format(stored)})</span>
        ) : null}
      </p>
      <button type="button" className={styles.save} disabled={!changed || pending} onClick={save}>
        {pending ? "Saving…" : "Save"}
      </button>
      {error ? (
        <p role="alert" className={styles.error}>
          {error}
        </p>
      ) : null}
    </div>
  );
}
