import still from "./home-background.jpg";
import styles from "./GlassPhoto.module.css";

// The photo behind the glass pages. Fixed and under everything (the body is transparent, see
// globals.css), so any page can render it once, anywhere, and it needs no data.
export function GlassPhoto() {
  return <div className={styles.photo} style={{ backgroundImage: `url(${still.src})` }} aria-hidden="true" />;
}
