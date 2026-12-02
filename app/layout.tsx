import Link from "next/link";
import type { Metadata } from "next";
import { Fraunces, Source_Sans_3 } from "next/font/google";
import "./globals.css";

const heading = Fraunces({
  variable: "--font-heading",
  subsets: ["latin"],
  display: "swap",
});

const body = Source_Sans_3({
  variable: "--font-body",
  subsets: ["latin"],
  display: "swap",
});

export const metadata: Metadata = {
  title: "Hype Check",
  description: "See where a science news article overstates the evidence in the study it cites.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${heading.variable} ${body.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col">
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-10 focus:bg-raised focus:px-3 focus:py-2"
        >
          Skip to content
        </a>
        <header className="border-b border-rule">
          <div className="mx-auto flex max-w-5xl items-baseline justify-between px-4 py-3 md:px-6">
            <Link href="/" className="font-serif text-xl font-semibold">
              Hype Check
            </Link>
            <span className="text-sm text-muted">Science news vs. the study it cites</span>
          </div>
        </header>
        <div id="main" className="flex-1">
          {children}
        </div>
      </body>
    </html>
  );
}
