"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { floatingRoot, useFloating } from "./floating";

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];
const DAYS = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"];
const LONG_DAYS = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];

const pad = (n: number) => String(n).padStart(2, "0");
const iso = (d: Date) =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
function parse(value: string | undefined): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value ?? "");
  return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null;
}
/** "2026-12-10" → "10/12/2026"; how dates are shown and typed. */
export function toDisplay(value: string | undefined): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value ?? "");
  return m ? `${m[3]}/${m[2]}/${m[1]}` : "";
}
/** "10/12/2026" (or "1/2/2026") → "2026-12-10"; null if not a real date. */
function fromDisplay(text: string): string | null {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(text.trim());
  if (!m) return null;
  const d = new Date(+m[3], +m[2] - 1, +m[1]);
  return d.getDate() === +m[1] && d.getMonth() === +m[2] - 1 ? iso(d) : null;
}
/** Keeps typing to digits and adds the slashes: "10122026" → "10/12/2026". */
function mask(text: string): string {
  if (/^\d{1,2}\/\d{1,2}\/\d{0,4}$/.test(text)) return text; // "1/2/2026"
  const digits = text.replace(/\D/g, "").slice(0, 8);
  return [digits.slice(0, 2), digits.slice(2, 4), digits.slice(4)]
    .filter(Boolean)
    .join("/");
}
const addDays = (d: Date, n: number) =>
  new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
function addMonths(d: Date, n: number) {
  const first = new Date(d.getFullYear(), d.getMonth() + n, 1);
  const last = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
  return new Date(
    first.getFullYear(),
    first.getMonth(),
    Math.min(d.getDate(), last),
  );
}

/**
 * A date field typed as DD/MM/YYYY (whatever the browser's language), with
 * a branded calendar from the calendar button. `value` and `onChange` use
 * ISO dates ("2026-12-10"), like a native date input.
 */
export function DatePicker({
  value,
  onChange,
  id,
  min,
  max,
  required,
  disabled,
  "aria-label": ariaLabel,
  "aria-describedby": describedBy,
}: {
  value: string;
  onChange: (value: string) => void;
  id?: string;
  min?: string;
  max?: string;
  required?: boolean;
  disabled?: boolean;
  "aria-label"?: string;
  "aria-describedby"?: string;
}) {
  const wrap = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  // What's typed; follows `value` whenever it changes from outside.
  const [text, setText] = useState(() => toDisplay(value));
  const [shownFor, setShownFor] = useState(value);
  if (value !== shownFor) {
    setShownFor(value);
    setText(toDisplay(value));
  }
  const menu = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [focus, setFocus] = useState<Date>(() => parse(value) ?? new Date());

  const close = useCallback((refocus = false) => {
    setOpen(false);
    if (refocus) toggle.current?.focus();
  }, []);
  const dismiss = useCallback(() => close(), [close]);
  const [root, setRoot] = useState<HTMLElement | null>(null);
  useFloating(open, wrap, menu, dismiss, 296, focus.getMonth());

  const lo = parse(min);
  const hi = parse(max);
  const allowed = (d: Date) => (!lo || d >= lo) && (!hi || d <= hi);
  const selected = parse(value);
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());

  // The browser's own form check: incomplete text, or outside min/max.
  useEffect(() => {
    const input = field.current;
    if (!input) return;
    const typed = fromDisplay(text);
    let problem = "";
    if (text && !typed) problem = "Enter the date as DD/MM/YYYY.";
    else if (typed && min && typed < min)
      problem = `Choose ${toDisplay(min)} or later.`;
    else if (typed && max && typed > max)
      problem = `Choose ${toDisplay(max)} or earlier.`;
    input.setCustomValidity(problem);
  }, [text, min, max]);

  function type(raw: string) {
    const next = mask(raw);
    setText(next);
    if (!next) {
      if (value) onChange("");
      return;
    }
    const typed = fromDisplay(next);
    if (typed && typed !== value) onChange(typed);
  }

  function show() {
    let start = selected ?? today;
    if (lo && start < lo) start = lo;
    if (hi && start > hi) start = hi;
    setFocus(start);
    setRoot(floatingRoot(wrap.current));
    setOpen(true);
  }
  function pick(d: Date) {
    if (!allowed(d)) return;
    onChange(iso(d));
    close(true);
  }

  // Move keyboard focus to the highlighted day.
  useEffect(() => {
    if (!open) return;
    menu.current
      ?.querySelector<HTMLButtonElement>(`[data-date="${iso(focus)}"]`)
      ?.focus();
  }, [open, focus]);

  function onGridKey(event: React.KeyboardEvent) {
    const moves: Record<string, () => Date> = {
      ArrowLeft: () => addDays(focus, -1),
      ArrowRight: () => addDays(focus, 1),
      ArrowUp: () => addDays(focus, -7),
      ArrowDown: () => addDays(focus, 7),
      PageUp: () => addMonths(focus, event.shiftKey ? -12 : -1),
      PageDown: () => addMonths(focus, event.shiftKey ? 12 : 1),
      Home: () => addDays(focus, -((focus.getDay() + 6) % 7)),
      End: () => addDays(focus, 6 - ((focus.getDay() + 6) % 7)),
    };
    if (moves[event.key]) {
      event.preventDefault();
      setFocus(moves[event.key]());
    }
  }

  // Six weeks starting on the Monday on or before the 1st.
  const first = new Date(focus.getFullYear(), focus.getMonth(), 1);
  const start = addDays(first, -((first.getDay() + 6) % 7));
  const days = Array.from({ length: 42 }, (_, i) => addDays(start, i));
  const prevOk =
    !lo || addMonths(first, -1) >= new Date(lo.getFullYear(), lo.getMonth(), 1);
  const nextOk = !hi || addMonths(first, 1) <= hi;

  return (
    <div className="date-field" ref={wrap} data-open={open || undefined}>
      <input
        ref={field}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        placeholder="DD/MM/YYYY"
        maxLength={10}
        id={id}
        value={text}
        required={required}
        disabled={disabled}
        aria-label={ariaLabel}
        aria-describedby={describedBy}
        onChange={(e) => type(e.target.value)}
        // Half-typed dates go back to the saved one when leaving the field.
        onBlur={() => {
          if (text && !fromDisplay(text)) setText(toDisplay(value));
        }}
      />
      <button
        ref={toggle}
        type="button"
        className="date-toggle"
        aria-label="Choose date from calendar"
        aria-haspopup="dialog"
        aria-expanded={open}
        disabled={disabled}
        onClick={() => (open ? close() : show())}
      >
        <CalendarDays size={17} aria-hidden />
      </button>
      {open &&
        root &&
        createPortal(
          <div
            ref={menu}
            className="date-menu"
            role="dialog"
            aria-label="Choose date"
            onBlur={(e) => {
              const next = e.relatedTarget as Node | null;
              if (
                next &&
                !menu.current?.contains(next) &&
                !wrap.current?.contains(next)
              )
                close();
            }}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.preventDefault();
                e.stopPropagation();
                close(true);
              }
            }}
          >
            <div className="date-head">
              <button
                type="button"
                className="date-nav"
                aria-label="Previous month"
                disabled={!prevOk}
                onClick={() => setFocus(addMonths(focus, -1))}
              >
                <ChevronLeft size={17} />
              </button>
              <strong aria-live="polite">
                {MONTHS[focus.getMonth()]} {focus.getFullYear()}
              </strong>
              <button
                type="button"
                className="date-nav"
                aria-label="Next month"
                disabled={!nextOk}
                onClick={() => setFocus(addMonths(focus, 1))}
              >
                <ChevronRight size={17} />
              </button>
            </div>
            <div className="date-grid" role="grid" onKeyDown={onGridKey}>
              {DAYS.map((d) => (
                <span key={d} className="date-dow" aria-hidden>
                  {d}
                </span>
              ))}
              {days.map((d) => {
                const key = iso(d);
                const inMonth = d.getMonth() === focus.getMonth();
                const isSelected = !!selected && key === iso(selected);
                const isFocus = key === iso(focus);
                return (
                  <button
                    key={key}
                    type="button"
                    data-date={key}
                    className="date-day"
                    data-outside={!inMonth || undefined}
                    data-today={key === iso(today) || undefined}
                    aria-pressed={isSelected}
                    aria-label={`${LONG_DAYS[d.getDay()]}, ${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`}
                    tabIndex={isFocus ? 0 : -1}
                    disabled={!allowed(d)}
                    onClick={() => pick(d)}
                  >
                    {d.getDate()}
                  </button>
                );
              })}
            </div>
            <div className="date-foot">
              <button
                type="button"
                className="date-link"
                disabled={!allowed(today)}
                onClick={() => pick(today)}
              >
                Today
              </button>
              {!required && value && (
                <button
                  type="button"
                  className="date-link"
                  onClick={() => {
                    onChange("");
                    close(true);
                  }}
                >
                  Clear
                </button>
              )}
            </div>
          </div>,
          root,
        )}
    </div>
  );
}
