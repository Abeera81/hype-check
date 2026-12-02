import Link from "next/link";
import { notFound } from "next/navigation";
import { ExampleBanner } from "@/components/Sections";
import { ResultsView } from "@/components/ResultsView";
import { listExampleSlugs, loadExample } from "@/lib/demo";

export const dynamicParams = false;

export function generateStaticParams() {
  return listExampleSlugs().map((slug) => ({ slug }));
}

export default async function ExamplePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const example = loadExample(slug);
  if (!example) notFound();
  return (
    <>
      {example.synthetic ? <ExampleBanner /> : null}
      <ResultsView result={example.result} />
      <div className="mx-auto max-w-5xl px-4 pb-10 md:px-6">
        <Link href="/" className="font-semibold underline underline-offset-4">
          Check your own article
        </Link>
      </div>
    </>
  );
}
