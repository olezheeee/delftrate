"use client";

import Link from "next/link";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ComponentProps } from "react";
import { unsavedNotice } from "@/lib/admin/manual-votes";
import styles from "./UnsavedVotes.module.css";

// Every manual-votes editor has its own Save, so unsaved values can sit in several editors at
// once. The editors report them here; while there are any, leaving the page asks first (the
// links through onNavigate, closing or reloading the tab through beforeunload) and a notice
// at the bottom of the screen names the editors that still have unsaved values.

type Report = (key: string, label: string | null) => void;

const UnsavedContext = createContext<{ labels: string[]; report: Report } | null>(null);

const LEAVE_QUESTION = "Leave this page? Manual votes that are not saved yet will be lost.";

export function UnsavedVotesProvider({ children }: { children: React.ReactNode }) {
  // Editor key to the label shown in the notice, in the order the editors reported.
  const [unsaved, setUnsaved] = useState<ReadonlyMap<string, string>>(() => new Map());

  const report = useCallback<Report>((key, label) => {
    setUnsaved((prev) => {
      if ((prev.get(key) ?? null) === label) return prev;
      const next = new Map(prev);
      if (label === null) next.delete(key);
      else next.set(key, label);
      return next;
    });
  }, []);

  const labels = useMemo(() => [...unsaved.values()], [unsaved]);
  const notice = unsavedNotice(labels);

  // Only listens while something is unsaved. With cacheComponents a page that is left stays
  // mounted but hidden, and its effects are cleaned up, so a hidden page does not ask either.
  useEffect(() => {
    if (labels.length === 0) return;
    const ask = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      // Older browsers only ask when returnValue is set.
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", ask);
    return () => window.removeEventListener("beforeunload", ask);
  }, [labels.length]);

  const value = useMemo(() => ({ labels, report }), [labels, report]);
  return (
    <UnsavedContext.Provider value={value}>
      {children}
      {notice ? (
        <p role="status" className={styles.notice}>
          {notice}
        </p>
      ) : null}
    </UnsavedContext.Provider>
  );
}

/** Tells the page whether this editor has unsaved values; `label` names it in the notice. */
export function useReportUnsaved(key: string, label: string, hasUnsaved: boolean) {
  const context = useContext(UnsavedContext);
  const report = context?.report;
  useEffect(() => {
    if (!report) return;
    report(key, hasUnsaved ? label : null);
  }, [report, key, label, hasUnsaved]);
  // Unmounting (or the page being hidden) takes the editor off the list.
  useEffect(() => {
    if (!report) return;
    return () => report(key, null);
  }, [report, key]);
}

/** A link that asks before leaving while manual votes on the page are not saved. */
export function GuardedLink(props: ComponentProps<typeof Link>) {
  const context = useContext(UnsavedContext);
  const hasUnsaved = (context?.labels.length ?? 0) > 0;
  const { onNavigate, ...rest } = props;
  return (
    <Link
      {...rest}
      onNavigate={(e) => {
        if (hasUnsaved && !window.confirm(LEAVE_QUESTION)) {
          e.preventDefault();
          return;
        }
        onNavigate?.(e);
      }}
    />
  );
}
