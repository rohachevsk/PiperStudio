import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Piper Studio — Local Text to Speech",
  description: "Turn text into natural speech with local Piper neural voices.",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-slate-50 text-slate-900 antialiased dark:bg-slate-950 dark:text-slate-100">
        {children}
      </body>
    </html>
  );
}
