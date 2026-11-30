import type { Metadata } from "next";
import { Geist, Geist_Mono, Instrument_Serif } from "next/font/google";
import { Suspense } from "react";
import { ViewAsBar } from "./_components/ViewAsBar";
import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });
const instrumentSerif = Instrument_Serif({
  variable: "--font-instrument-serif",
  subsets: ["latin"],
  weight: "400",
  style: "italic",
});

export const metadata: Metadata = {
  title: "DelftRate — Know your course before the first lecture",
  description:
    "DelftRate is a student-run place to rate courses, subjects and the professors who teach them, across the faculties of TU Delft.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} ${instrumentSerif.variable}`}
    >
      <body>
        {children}
        {/* Reads a cookie, so it is rendered per request behind its own boundary. It shows only
            for the one account that is using "View as". */}
        <Suspense fallback={null}>
          <ViewAsBar />
        </Suspense>
      </body>
    </html>
  );
}
