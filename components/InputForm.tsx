"use client";

import { useId } from "react";

export type FormState = {
  tab: "url" | "text";
  url: string;
  text: string;
  paper: string;
  paperOpen: boolean;
};

export function InputForm({
  form,
  onChange,
  onSubmit,
  disabled,
}: {
  form: FormState;
  onChange: (next: FormState) => void;
  onSubmit: () => void;
  disabled?: boolean;
}) {
  const baseId = useId();
  const tabs = [
    { key: "url" as const, label: "Article link" },
    { key: "text" as const, label: "Paste article text" },
  ];
  const canSubmit = form.tab === "url" ? form.url.trim() !== "" : form.text.trim() !== "";

  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (canSubmit && !disabled) onSubmit();
      }}
    >
      <div role="tablist" aria-label="How to provide the article" className="flex gap-2 border-b border-rule">
        {tabs.map((tab, index) => (
          <button
            key={tab.key}
            type="button"
            role="tab"
            id={`${baseId}-tab-${tab.key}`}
            aria-selected={form.tab === tab.key}
            aria-controls={`${baseId}-panel`}
            tabIndex={form.tab === tab.key ? 0 : -1}
            onClick={() => onChange({ ...form, tab: tab.key })}
            onKeyDown={(event) => {
              if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
                event.preventDefault();
                onChange({ ...form, tab: tabs[(index + 1) % tabs.length].key });
              }
            }}
            className={`-mb-px border-b-4 px-3 py-2 font-semibold ${
              form.tab === tab.key ? "border-ink text-ink" : "border-transparent text-muted"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>
      <div role="tabpanel" id={`${baseId}-panel`} aria-labelledby={`${baseId}-tab-${form.tab}`}>
        {form.tab === "url" ? (
          <>
            <label htmlFor={`${baseId}-url`} className="block font-semibold">
              Link to the news article
            </label>
            <input
              id={`${baseId}-url`}
              type="url"
              inputMode="url"
              autoComplete="off"
              placeholder="https://example.com/science-story"
              value={form.url}
              onChange={(event) => onChange({ ...form, url: event.target.value })}
              className="mt-1 w-full rounded border border-neutral-line bg-raised px-3 py-2"
            />
          </>
        ) : (
          <>
            <label htmlFor={`${baseId}-text`} className="block font-semibold">
              Article text
            </label>
            <textarea
              id={`${baseId}-text`}
              rows={8}
              placeholder="Paste the full text of the article here"
              value={form.text}
              onChange={(event) => onChange({ ...form, text: event.target.value })}
              className="mt-1 w-full rounded border border-neutral-line bg-raised px-3 py-2"
            />
          </>
        )}
      </div>
      <details
        open={form.paperOpen}
        onToggle={(event) => {
          const open = (event.currentTarget as HTMLDetailsElement).open;
          if (open !== form.paperOpen) onChange({ ...form, paperOpen: open });
        }}
      >
        <summary className="font-semibold underline decoration-dotted underline-offset-4">
          I know which study it is
        </summary>
        <label htmlFor={`${baseId}-paper`} className="mt-2 block text-sm text-muted">
          A DOI, a PubMed or PMC link, or the pasted abstract
        </label>
        <textarea
          id={`${baseId}-paper`}
          rows={3}
          value={form.paper}
          onChange={(event) => onChange({ ...form, paper: event.target.value })}
          className="mt-1 w-full rounded border border-neutral-line bg-raised px-3 py-2"
        />
      </details>
      <button
        type="submit"
        disabled={!canSubmit || disabled}
        className="rounded bg-ink px-6 py-3 font-semibold text-paper disabled:opacity-50"
      >
        Analyze
      </button>
    </form>
  );
}
