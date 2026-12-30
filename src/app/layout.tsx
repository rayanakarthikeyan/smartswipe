import type { Metadata } from "next";
import "@fontsource-variable/inter/index.css";
import "@fontsource-variable/space-grotesk/index.css";
import "./globals.css";

export const metadata: Metadata = {
  title: {
    default: "SmartSwipe · Play your interests",
    template: "%s · SmartSwipe",
  },
  description:
    "Swipe through trivia, find hidden connections and uncover rare answers in games grounded in Wikipedia.",
};
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
