"use client";

// The rating menu as a native dialog. The card owns the rating state and passes the content in,
// so the values survive closing and reopening. Esc closes it natively, a click on the backdrop
// closes it here, and the page behind it does not scroll while it is open.
import { useEffect, useId, useRef, type ReactNode } from "react";
import styles from "./RatingDialog.module.css";

export function RatingDialog({
  open,
  onClose,
  title,
  subtitle,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle: string;
  children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  // True when the press that may end in a click started on the backdrop itself.
  const pressedBackdrop = useRef(false);
  const titleId = useId();

  // Follows the state of the card. The native close (Esc) reports back through onClose.
  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (open && !element.open) element.showModal();
    else if (!open && element.open) element.close();
    // When the page is hidden (the route stays mounted after a navigation) or unmounted, only
    // effects are cleaned up: the modal must not stay in the top layer and block the next page.
    // The close event this fires calls onClose, which only sets the card's open flag to false:
    // harmless on a hidden route, and the dialog is then closed when the page comes back.
    return () => {
      if (element.open) element.close();
    };
  }, [open]);

  // Locks the page scroll while open. The scrollbar leaves, so its width is kept as padding and
  // the page behind does not jump sideways.
  useEffect(() => {
    if (!open) return;
    const root = document.documentElement;
    const before = { overflow: root.style.overflow, padding: root.style.paddingRight };
    const bar = window.innerWidth - root.clientWidth;
    root.style.overflow = "hidden";
    if (bar > 0) root.style.paddingRight = `${bar}px`;
    return () => {
      root.style.overflow = before.overflow;
      root.style.paddingRight = before.padding;
    };
  }, [open]);

  return (
    <dialog
      ref={dialog}
      className={styles.dialog}
      aria-labelledby={titleId}
      onClose={onClose}
      onPointerDown={(event) => {
        pressedBackdrop.current = event.target === dialog.current;
      }}
      onClick={(event) => {
        // Only a press and a release both on the backdrop: selecting text and letting go outside
        // the dialog must not close it.
        if (event.target === dialog.current && pressedBackdrop.current) onClose();
        pressedBackdrop.current = false;
      }}
    >
      <div className={styles.frame}>
        <header className={styles.head}>
          <div className={styles.titles}>
            <h2 id={titleId} className={styles.title}>
              {title}
            </h2>
            <p className={styles.subtitle}>{subtitle}</p>
          </div>
          <button type="button" className={styles.close} aria-label="Close" onClick={onClose}>
            <span aria-hidden="true">✕</span>
          </button>
        </header>
        <div className={styles.body}>{children}</div>
      </div>
    </dialog>
  );
}
