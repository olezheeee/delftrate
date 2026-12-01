"use client";

import { useId, useState, useTransition } from "react";
import {
  MAX_COUNT,
  MAX_VALUE,
  changedDrafts,
  draftsAfterConflict,
  manualTotal,
  startValue,
  voteKey,
} from "@/lib/admin/manual-votes";
import { setManualVotes } from "./actions";
import { useReportUnsaved } from "./UnsavedVotes";
import styles from "./ManualVotes.module.css";

type Props = {
  courseId: string;
  professorId: string | null;
  /** A part of the course, for the subject criteria of that part. Left out: the course as a whole. */
  partId?: string | null;
  criterion: string;
  label: string;
  /** "Subject", the part's name or the professor's name, to name this editor in the unsaved-votes notice. */
  owner: string;
  /** [value, count] pairs stored in the database. */
  initial: Array<[number, number]>;
};

const VALUES = Array.from({ length: MAX_VALUE + 1 }, (_, i) => i);

export function ManualVotes({ courseId, professorId, partId = null, criterion, label, owner, initial }: Props) {
  const id = useId();
  const [stored, setStored] = useState<Map<number, number>>(() => new Map(initial));
  // One unsaved count per value. Switching to another value keeps all of them, and Save writes
  // every one that differs from the stored count, so no slider position is lost.
  const [drafts, setDrafts] = useState<Map<number, number>>(() => new Map());
  // The page is refreshed after every change, also one made by another admin in the meantime:
  // the counts from the server then win over what this editor remembered. Unsaved drafts stay,
  // because a refresh also arrives between the values of a Save that writes several one by
  // one; only a draft that now equals the stored count is dropped.
  const initialKey = JSON.stringify(initial);
  const [seen, setSeen] = useState(initialKey);
  if (initialKey !== seen) {
    const fresh = new Map(initial);
    setSeen(initialKey);
    setStored(fresh);
    setDrafts((prev) => new Map([...prev].filter(([v, n]) => n !== (fresh.get(v) ?? 0))));
  }
  const [value, setValue] = useState(() => startValue(stored));
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const storedCount = stored.get(value) ?? 0;
  const count = drafts.get(value) ?? storedCount;
  const unsaved = changedDrafts(stored, drafts);
  useReportUnsaved(voteKey(professorId, criterion, partId), `${owner}: ${label}`, unsaved.length > 0);

  function setDraft(v: number, n: number) {
    setDrafts((prev) => {
      const next = new Map(prev);
      if (n === (stored.get(v) ?? 0)) next.delete(v);
      else next.set(v, n);
      return next;
    });
  }

  function save() {
    const saving = unsaved;
    // The stored counts this editor shows. Each one goes with its new count, and the database
    // refuses the write when another admin (or another tab) changed it since.
    const shown = stored;
    setError(null);
    startTransition(async () => {
      // A thrown action (no network, the session ended) would otherwise replace the whole page
      // with the error screen. Values are saved one by one, lowest first; on the first failure
      // the rest stay as unsaved drafts so they can be saved again.
      try {
        for (const [v, n] of saving) {
          const result = await setManualVotes({
            courseId,
            professorId,
            partId,
            criterion,
            value: v,
            expectedCount: shown.get(v) ?? 0,
            count: n,
          });
          if (!result.ok) {
            // Changed elsewhere: show what is stored now and keep the admin's value as a draft,
            // so they can compare and save again. The rest stay unsaved too.
            if ("conflict" in result && result.current !== null) {
              const current = result.current;
              setStored((prev) => new Map(prev).set(v, current));
              setDrafts((prev) => draftsAfterConflict(prev, v, current));
            }
            setError(result.error);
            return;
          }
          setStored((prev) => new Map(prev).set(v, n));
          setDrafts((prev) => {
            const next = new Map(prev);
            next.delete(v);
            return next;
          });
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
          const draft = unsaved.find(([uv]) => uv === v)?.[1];
          const base = has ? `${v}, has ${stored.get(v)} votes` : `${v}`;
          return (
            <button
              key={v}
              type="button"
              className={`${styles.value} ${has ? styles.has : ""} ${draft !== undefined ? styles.unsaved : ""}`}
              aria-pressed={v === value}
              aria-label={draft !== undefined ? `${base}, ${draft} not saved` : base}
              disabled={pending}
              onClick={() => {
                setValue(v);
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
          onChange={(e) => setDraft(value, Number(e.target.value))}
        />
        <output htmlFor={`${id}-count`} className={styles.number}>
          {count}
        </output>
        <button type="button" className={styles.save} disabled={unsaved.length === 0 || pending} onClick={save}>
          {pending ? "Saving…" : "Save"}
        </button>
        {unsaved.length > 0 ? (
          <span className={styles.unsavedNote}>
            {unsaved.length} {unsaved.length === 1 ? "value" : "values"} not saved yet
          </span>
        ) : null}
      </div>

      {error ? (
        <p role="alert" className={styles.error}>
          {error}
        </p>
      ) : null}
    </div>
  );
}
