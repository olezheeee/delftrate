import Link from "next/link";
import styles from "./SiteFooter.module.css";

// A quiet line at the bottom of the public pages. It reads no data, so it needs no <Suspense>.
// It sits in a column layout (flex, column) and pushes itself to the bottom of the screen.
export function SiteFooter() {
  return (
    <footer className={styles.footer}>
      <span>DelftRate · student-run</span>
      <Link href="/privacy" className={styles.link}>
        Privacy
      </Link>
    </footer>
  );
}
