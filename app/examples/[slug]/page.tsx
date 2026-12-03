import { notFound } from "next/navigation";
import { ExampleBanner, ExampleNote } from "@/components/Sections";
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
      {example.articleTextPasted ? (
        <ExampleNote>
          {example.note ?? "The article text was pasted because the site blocks automated fetching."}
        </ExampleNote>
      ) : null}
      <ResultsView result={example.result} />
    </>
  );
}
