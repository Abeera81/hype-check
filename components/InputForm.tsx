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
  const fieldClass = "mt-1 w-full border border-ink bg-card-alt px-3 py-2";

  return (
    <form
      className="record space-y-4 p-4 md:p-6"
      onSubmit={(event) => {
        event.preventDefault();
        if (canSubmit && !disabled) onSubmit();
      }}
    >
      <p className="label-mono text-muted">Record · New check</p>
      <div role="tablist" aria-label="How to provide the article" className="flex gap-2 border-b border-ink">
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
              const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
              const target =
                event.key === "Home" ? 0 : event.key === "End" ? tabs.length - 1 : (index + step + tabs.length) % tabs.length;
              if (step !== 0 || event.key === "Home" || event.key === "End") {
                event.preventDefault();
                const next = tabs[target];
                onChange({ ...form, tab: next.key });
                document.getElementById(`${baseId}-tab-${next.key}`)?.focus();
              }
            }}
            className={`label-mono -mb-px border border-b-0 px-3 py-2 font-medium ${
              form.tab === tab.key ? "border-ink bg-ink text-card" : "border-transparent text-muted"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>
      <div role="tabpanel" id={`${baseId}-panel`} aria-labelledby={`${baseId}-tab-${form.tab}`}>
        {form.tab === "url" ? (
          <>
            <label htmlFor={`${baseId}-url`} className="label-mono block font-medium">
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
              className={fieldClass}
            />
          </>
        ) : (
          <>
            <label htmlFor={`${baseId}-text`} className="label-mono block font-medium">
              Article text
            </label>
            <textarea
              id={`${baseId}-text`}
              rows={8}
              placeholder="Paste the full text of the article here"
              value={form.text}
              onChange={(event) => onChange({ ...form, text: event.target.value })}
              className={fieldClass}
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
        <summary className="label-mono font-medium underline decoration-dotted underline-offset-4">
          I know which study it is
        </summary>
        <label htmlFor={`${baseId}-paper`} className="mt-2 block text-sm text-muted">
          A DOI, an arXiv, PubMed or PMC link, or the pasted abstract
        </label>
        <textarea
          id={`${baseId}-paper`}
          rows={3}
          value={form.paper}
          onChange={(event) => onChange({ ...form, paper: event.target.value })}
          className={fieldClass}
        />
      </details>
      <button
        type="submit"
        disabled={!canSubmit || disabled}
        className="font-display bg-ink px-8 py-3 text-xl text-card disabled:opacity-50"
      >
        Analyze
      </button>
    </form>
  );
}
