"use client";

import Link from "next/link";
import { Footer } from "@/components/Sections";
import { Masthead } from "@/components/Masthead";

export default function ErrorPage({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <>
      <Masthead />
      <main id="main" tabIndex={-1} className="mx-auto max-w-6xl space-y-6 px-4 py-12 focus:outline-none md:px-6 md:py-20">
        <p className="label-mono text-red-ink">Record · Something went wrong</p>
        <h1 className="max-w-3xl text-5xl leading-[0.95] md:text-7xl">This page could not be drawn.</h1>
        <p className="max-w-2xl text-lg">
          Something broke on our side. Nothing you entered has been saved. Try again, or go back to the start.
        </p>
        <div className="flex flex-wrap gap-3">
          <button type="button" onClick={reset} className="font-display bg-ink px-8 py-3 text-xl text-card">
            Try again
          </button>
          <Link href="/" className="label-mono record px-4 py-3 font-medium">
            Back to the start
          </Link>
        </div>
      </main>
      <Footer />
    </>
  );
}
