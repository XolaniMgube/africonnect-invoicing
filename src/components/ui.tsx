"use client";
import {
  Children,
  cloneElement,
  isValidElement,
  useId,
  useRef,
  type ReactElement,
} from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { Search, X, FileText, ArrowRight, CircleAlert } from "lucide-react";
import { Select } from "./select";
import { DatePicker } from "./date-picker";
import { ColorField } from "./color-field";
import Link from "next/link";
import Image from "next/image";
import type { Business } from "@/domain/types";
export function Button({
  children,
  variant = "primary",
  className = "",
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "secondary" | "ghost" | "danger";
}) {
  return (
    <button className={`btn ${variant} ${className}`} {...props}>
      {children}
    </button>
  );
}
/** Custom controls that take an `id` from Field, like native inputs do. */
const CONTROLS: unknown[] = [Select, DatePicker, ColorField];
const isControl = (type: unknown) =>
  ["input", "select", "textarea"].includes(String(type)) ||
  CONTROLS.includes(type);
function hasRequired(nodes: React.ReactNode): boolean {
  let found = false;
  Children.forEach(nodes, (child) => {
    if (found || !isValidElement(child)) return;
    const props = child.props as Record<string, unknown>;
    if (isControl(child.type) && props.required) found = true;
    else if (props.children)
      found = hasRequired(props.children as React.ReactNode);
  });
  return found;
}
/**
 * A labelled form field. Links the label, hint and error to the control
 * inside, and marks required fields with an asterisk.
 */
export function Field({
  label,
  children,
  hint,
  error,
  size,
}: {
  label: string;
  children: React.ReactNode;
  hint?: string;
  error?: string;
  /** Width inside a `.form-cols` grid: sm ⅓, md ½, lg ⅔, full. */
  size?: "sm" | "md" | "lg" | "full";
}) {
  const id = useId();
  const described =
    [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(" ") ||
    undefined;
  function associate(nodes: React.ReactNode): React.ReactNode {
    return Children.map(nodes, (child) => {
      if (!isValidElement(child)) return child;
      const element = child as ReactElement<Record<string, unknown>>;
      if (isControl(element.type))
        return cloneElement(element, {
          id,
          "aria-describedby": described,
          ...(error ? { "aria-invalid": true } : {}),
        });
      return element.props.children
        ? cloneElement(element, {
            children: associate(element.props.children as React.ReactNode),
          })
        : element;
    });
  }
  return (
    <div className={size ? `field field-${size}` : "field"}>
      <label htmlFor={id}>{label}</label>
      {/* Outside the label, so the field's name stays exactly `label`. */}
      {hasRequired(children) && (
        <span className="required-mark" aria-hidden>
          *
        </span>
      )}
      {associate(children)}
      {error && (
        <small className="field-error" id={`${id}-error`}>
          <CircleAlert size={14} aria-hidden />
          {error}
        </small>
      )}
      {hint && <small id={`${id}-hint`}>{hint}</small>}
    </div>
  );
}
/** Search field with a clear button once something is typed. */
export function SearchBox({
  value,
  onChange,
  placeholder = "Search…",
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
}) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <div className="search-box">
      <Search size={17} aria-hidden />
      <input
        ref={input}
        type="search"
        aria-label={placeholder}
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
      {value && (
        <button
          type="button"
          className="search-clear"
          aria-label="Clear search"
          onClick={() => {
            onChange("");
            input.current?.focus();
          }}
        >
          <X size={15} />
        </button>
      )}
    </div>
  );
}
/** True while a dropdown or calendar is open, so Escape closes that first. */
const floatingOpen = () =>
  !!document.querySelector(".select-menu, .date-menu, .color-menu");
export function Modal({
  open,
  onOpenChange,
  title,
  description,
  children,
  wide = false,
  medium = false,
  flush = false,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  title: string;
  description?: string;
  children: React.ReactNode;
  wide?: boolean;
  /** Between the default and `wide`: for forms with two columns. */
  medium?: boolean;
  /** The content lays itself out (no padding or scrolling of its own). */
  flush?: boolean;
}) {
  const opener = useRef<HTMLElement | null>(null);
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="dialog-overlay" />
        <DialogPrimitive.Content
          className={`dialog ${wide ? "wide" : medium ? "medium" : ""}`}
          onOpenAutoFocus={() => {
            opener.current = document.activeElement as HTMLElement;
          }}
          onEscapeKeyDown={(event) => {
            if (floatingOpen()) event.preventDefault();
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            if (opener.current?.isConnected) opener.current.focus();
          }}
        >
          <div className="dialog-header">
            <div>
              <DialogPrimitive.Title>{title}</DialogPrimitive.Title>
              <DialogPrimitive.Description>
                {description || "Review the details below."}
              </DialogPrimitive.Description>
            </div>
            <DialogPrimitive.Close
              className="icon-btn"
              aria-label="Close dialog"
            >
              <X size={20} />
            </DialogPrimitive.Close>
          </div>
          {/* Only this part scrolls; the header (and .dialog-actions, which
              stick to the bottom) stay put. */}
          <div className={flush ? "dialog-body flush" : "dialog-body"}>
            {children}
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
/** Closes the surrounding Modal, through its usual close checks. */
export function ModalClose({ children }: { children: React.ReactElement }) {
  return <DialogPrimitive.Close asChild>{children}</DialogPrimitive.Close>;
}
export function Empty({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="empty">
      <span className="empty-icon">
        <FileText size={27} />
      </span>
      <h3>{title}</h3>
      <p>{description}</p>
      {children}
    </div>
  );
}
export function Badge({ status, label }: { status: string; label?: string }) {
  return (
    <span className={`badge ${status}`}>
      <span />
      {label ?? status}
    </span>
  );
}
export function BusinessMark({
  business,
  small = false,
}: {
  business: Pick<Business, "name" | "accent" | "logo">;
  small?: boolean;
}) {
  return (
    <span
      className={`business-mark ${small ? "small" : ""}`}
      style={{ background: business.accent + "16", color: business.accent }}
    >
      {business.logo ? (
        <Image src={business.logo} alt="" width={64} height={64} unoptimized />
      ) : (
        business.name
          .split(" ")
          .slice(0, 2)
          .map((w) => w[0])
          .join("")
      )}
    </span>
  );
}
export function PageHeading({
  eyebrow,
  title,
  children,
}: {
  eyebrow?: string;
  title: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="page-heading">
      <div>
        {eyebrow && <div className="eyebrow">{eyebrow}</div>}
        <h1>{title}</h1>
      </div>
      <div className="actions">{children}</div>
    </div>
  );
}
export function TextLink({
  href,
  children,
}: {
  href: string;
  children: React.ReactNode;
}) {
  return (
    <Link className="text-link" href={href}>
      {children}
      <ArrowRight size={16} />
    </Link>
  );
}
