"use client";
import { Check } from "lucide-react";

/**
 * A titled group of related fields, separated from the next group by a
 * hairline. Put fields in `<div className="form-cols">` to lay them out on
 * the six-column grid (see Field's `size`).
 */
export function FormSection({
  title,
  description,
  children,
  id,
}: {
  title?: string;
  description?: string;
  children: React.ReactNode;
  id?: string;
}) {
  // A plain group with a heading, not a named region: its title often
  // matches a field's label (e.g. "Message").
  return (
    <div className="form-block" id={id}>
      {title && (
        <header className="form-block-head">
          <h3>{title}</h3>
          {description && <p>{description}</p>}
        </header>
      )}
      {children}
    </div>
  );
}

export type Step = { title: string; description: string };

/**
 * Left-hand step list of a multi-step form: the current step is marked,
 * finished steps get a tick, and only steps already reached can be opened.
 * With `page`, the same list follows the sections of a long form instead.
 */
export function StepNav({
  steps,
  current,
  reached = steps.length - 1,
  done = () => false,
  onSelect,
  page = false,
}: {
  steps: Step[];
  current: number;
  /** Highest step index the user may jump to. */
  reached?: number;
  done?: (index: number) => boolean;
  onSelect: (index: number) => void;
  /** Sections of one long form (Business settings) rather than steps. */
  page?: boolean;
}) {
  return (
    <nav
      className={page ? "step-nav page-nav" : "step-nav"}
      aria-label={page ? "Sections" : "Form steps"}
    >
      <ol>
        {steps.map((step, i) => {
          const finished = i !== current && done(i);
          return (
            <li key={step.title}>
              <button
                type="button"
                aria-current={
                  i === current ? (page ? "location" : "step") : undefined
                }
                disabled={i > reached}
                onClick={() => onSelect(i)}
              >
                <span className="step-marker" data-done={finished || undefined}>
                  {finished ? <Check size={14} strokeWidth={3} /> : i + 1}
                </span>
                <span className="step-text">
                  <strong>{step.title}</strong>
                  <small>{step.description}</small>
                </span>
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

/** The browser's own required/format checks for the fields inside `root`. */
export function reportInvalid(root: HTMLElement | null): boolean {
  const fields = root?.querySelectorAll<
    HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement
  >("input, textarea, select");
  for (const field of fields ?? [])
    if (!field.checkValidity()) {
      field.reportValidity();
      return true;
    }
  return false;
}
