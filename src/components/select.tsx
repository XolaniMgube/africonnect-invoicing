"use client";
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, Search } from "lucide-react";
import { floatingRoot, useFloating } from "./floating";

export type SelectOption = {
  value: string;
  label: string;
  icon?: React.ReactNode;
};

/** Options above this count get a search box in the menu. */
const SEARCH_FROM = 8;

/**
 * The app's dropdown: a button that opens a floating listbox. Works with
 * `Field` (which passes `id`, so the label names it) or on its own with
 * `aria-label`. Keyboard: arrows, Home/End, type-to-jump, Enter/Space to
 * pick, Escape or Tab to close.
 */
export function Select({
  value,
  onChange,
  options,
  id,
  placeholder = "Choose…",
  disabled,
  required,
  leadingIcon,
  menuLabel,
  searchable,
  className = "",
  "aria-label": ariaLabel,
  "aria-describedby": describedBy,
}: {
  value: string;
  onChange: (value: string) => void;
  options: SelectOption[];
  id?: string;
  placeholder?: string;
  disabled?: boolean;
  required?: boolean;
  leadingIcon?: React.ReactNode;
  /** Small heading at the top of the menu, e.g. "Filter by status". */
  menuLabel?: string;
  /** Defaults to on for long lists. */
  searchable?: boolean;
  className?: string;
  "aria-label"?: string;
  "aria-describedby"?: string;
}) {
  const auto = useId();
  const listId = `${auto}-list`;
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const typed = useRef({ text: "", at: 0 });
  const withSearch = searchable ?? options.length > SEARCH_FROM;

  const selected = options.find((o) => o.value === value);
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q
      ? options.filter((o) => o.label.toLowerCase().includes(q))
      : options;
  }, [options, query]);

  const close = useCallback((refocus = false) => {
    setOpen(false);
    setQuery("");
    if (refocus) trigger.current?.focus();
  }, []);
  const dismiss = useCallback(() => close(), [close]);
  const [root, setRoot] = useState<HTMLElement | null>(null);
  useFloating(open, trigger, menu, dismiss, 220, shown.length);

  function show() {
    if (disabled) return;
    const at = options.findIndex((o) => o.value === value);
    setActive(Math.max(0, at));
    setRoot(floatingRoot(trigger.current));
    setOpen(true);
  }
  function pick(option: SelectOption) {
    if (option.value !== value) onChange(option.value);
    close(true);
  }

  // Focus the search box when the menu opens.
  useEffect(() => {
    if (open && withSearch) search.current?.focus();
  }, [open, withSearch]);
  // Keep the highlighted option in view.
  useEffect(() => {
    if (!open) return;
    menu.current
      ?.querySelector(`[data-index="${active}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [open, active]);

  function onKey(event: React.KeyboardEvent) {
    const last = shown.length - 1;
    if (!open) {
      if (["ArrowDown", "ArrowUp", "Enter", " "].includes(event.key)) {
        event.preventDefault();
        show();
      }
      return;
    }
    switch (event.key) {
      case "ArrowDown":
        event.preventDefault();
        setActive((i) => Math.min(last, i + 1));
        return;
      case "ArrowUp":
        event.preventDefault();
        setActive((i) => Math.max(0, i - 1));
        return;
      case "Home":
        if (withSearch) return;
        event.preventDefault();
        setActive(0);
        return;
      case "End":
        if (withSearch) return;
        event.preventDefault();
        setActive(last);
        return;
      case "Enter":
        event.preventDefault();
        if (shown[active]) pick(shown[active]);
        return;
      case " ":
        if (withSearch) return;
        event.preventDefault();
        if (shown[active]) pick(shown[active]);
        return;
      case "Escape":
        event.preventDefault();
        event.stopPropagation();
        close(true);
        return;
      case "Tab":
        close();
        return;
    }
    // Type-to-jump, like a native select.
    if (!withSearch && event.key.length === 1 && /\S/.test(event.key)) {
      const now = Date.now();
      const t = typed.current;
      t.text = (now - t.at < 700 ? t.text : "") + event.key.toLowerCase();
      t.at = now;
      const hit = shown.findIndex((o) =>
        o.label.toLowerCase().startsWith(t.text),
      );
      if (hit >= 0) setActive(hit);
    }
  }

  const optionId = (i: number) => `${auto}-opt-${i}`;

  return (
    <div className={`select ${className}`} data-open={open || undefined}>
      <button
        ref={trigger}
        type="button"
        id={id}
        className="select-trigger"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-activedescendant={
          open && !withSearch && shown[active] ? optionId(active) : undefined
        }
        aria-label={ariaLabel}
        aria-describedby={describedBy}
        aria-required={required || undefined}
        disabled={disabled}
        onClick={() => (open ? close() : show())}
        onKeyDown={onKey}
      >
        {leadingIcon && <span className="select-lead">{leadingIcon}</span>}
        <span className={`select-value${selected ? "" : " placeholder"}`}>
          {selected?.icon && !leadingIcon && (
            <span className="select-icon">{selected.icon}</span>
          )}
          <span className="select-text">{selected?.label ?? placeholder}</span>
        </span>
        <ChevronDown size={17} className="select-chevron" aria-hidden />
      </button>
      {required && (
        // Lets the browser's own form check stop an empty required choice.
        <input
          className="select-native"
          tabIndex={-1}
          aria-hidden
          required
          value={value}
          onChange={() => {}}
          onFocus={() => trigger.current?.focus()}
        />
      )}
      {open &&
        root &&
        createPortal(
          <div
            ref={menu}
            className="select-menu"
            onKeyDown={withSearch ? onKey : undefined}
          >
            {menuLabel && <div className="select-menu-label">{menuLabel}</div>}
            {withSearch && (
              <div className="select-search">
                <Search size={15} aria-hidden />
                <input
                  ref={search}
                  value={query}
                  placeholder="Search…"
                  aria-label="Search options"
                  aria-controls={listId}
                  aria-activedescendant={
                    shown[active] ? optionId(active) : undefined
                  }
                  onChange={(e) => {
                    setQuery(e.target.value);
                    setActive(0);
                  }}
                />
              </div>
            )}
            <ul
              id={listId}
              role="listbox"
              aria-label={menuLabel || ariaLabel}
              className="select-options"
              data-scroll
            >
              {shown.map((o, i) => {
                const isSelected = o.value === value;
                return (
                  <li
                    key={o.value}
                    id={optionId(i)}
                    role="option"
                    aria-selected={isSelected}
                    data-value={o.value}
                    data-index={i}
                    data-active={i === active || undefined}
                    onPointerMove={() => setActive(i)}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => pick(o)}
                  >
                    {o.icon && <span className="select-icon">{o.icon}</span>}
                    <span className="select-text">{o.label}</span>
                    {isSelected && (
                      <Check size={16} className="select-check" aria-hidden />
                    )}
                  </li>
                );
              })}
              {!shown.length && <li className="select-empty">No matches</li>}
            </ul>
          </div>,
          root,
        )}
    </div>
  );
}
