import Link from "next/link";
import { Footer } from "@/components/Sections";
import { Masthead } from "@/components/Masthead";

export default function NotFound() {
  return (
    <>
      <Masthead />
      <main id="main" tabIndex={-1} className="mx-auto max-w-6xl space-y-6 px-4 py-12 focus:outline-none md:px-6 md:py-20">
        <p className="label-mono text-ink">Record · Error 404</p>
        <h1 className="max-w-3xl text-5xl leading-[0.95] md:text-7xl">That page is not in the archive.</h1>
        <p className="max-w-2xl text-lg">
          The link may be mistyped, or the example may have been removed. You can check a new article or open one of the
          examples.
        </p>
        <div className="flex flex-wrap gap-3">
          <Link href="/" className="font-display bg-ink px-8 py-3 text-xl text-card">
            Check an article
          </Link>
          <Link href="/examples/social-media-depression" className="label-mono record px-4 py-3 font-medium">
            Open an example
          </Link>
        </div>
      </main>
      <Footer />
    </>
  );
}
