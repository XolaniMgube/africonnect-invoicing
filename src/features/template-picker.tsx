"use client";
import { useState } from "react";
import { Eye, Pipette, RotateCcw } from "lucide-react";
import { Button, Field, Modal } from "@/components/ui";
import { ColorField } from "@/components/color-field";
import { useData } from "@/components/provider";
import { DEFAULT_COLOURS } from "@/domain/colors";
import { logoColours } from "./logo-colours";
import { blankDocument, calculate } from "@/domain/documents";
import { DOCUMENT_TEMPLATES, templateOf } from "@/domain/templates";
import type { Business, BusinessDocument } from "@/domain/types";
import { DocumentPreview } from "./document-preview";

/** A fictional document in the business's current design, for previewing. */
export function sampleDocument(
  business: Business,
  kind: BusinessDocument["kind"] = "invoice",
): BusinessDocument {
  const doc = blankDocument(business, kind, {
    id: "sample-customer",
    businessId: business.id,
    name: "Sample Customer (Pty) Ltd",
    contact: "",
    email: "accounts@customer.example",
    phone: "+27 00 000 0000",
    address: "1 Example Street\nJohannesburg, 2000",
    registration: "",
    vat: "",
  });
  doc.lines = [
    ["Consultation", "Initial site visit and assessment", 1, 1500],
    ["Materials", "", 4, 320],
    ["Delivery", "", 1, 450],
  ].map(([name, description, quantity, price], i) => ({
    id: `sample-${i}`,
    name: String(name),
    description: String(description),
    unit: "Item",
    quantity: Number(quantity),
    price: Number(price),
  }));
  const prefix = (
    kind === "invoice" ? business.invoicePrefix : business.quotationPrefix
  ).trim();
  doc.number = `${prefix ? `${prefix}-` : ""}0001`;
  doc.status = "issued";
  doc.totals = calculate(doc.lines, doc.taxRate);
  return doc;
}

/** Small drawing of each template's layout, in the business's colours. */
export function Thumbnail({
  id,
  accent,
  secondary,
}: {
  id: Business["template"];
  accent: string;
  secondary: string;
}) {
  return (
    <svg viewBox="0 0 60 80" aria-hidden="true" className="template-thumb">
      <rect width="60" height="80" fill="#fafafa" />
      {id === "wave" ? (
        <>
          <path d="M0 0H60V9C48 5 40 3 30 4C20 5 10 7 0 5Z" fill={secondary} />
          <path d="M0 0H60V2C50 5 40 6 30 6C20 6 10 5 0 7Z" fill={accent} />
          <rect x="6" y="13" width="10" height="5" rx="1" fill={accent} />
          <rect x="36" y="13" width="18" height="5" fill="#2b2f36" />
          <rect x="6" y="22" width="14" height="1.6" fill="#9aa39a" />
          <rect x="40" y="22" width="14" height="1.6" fill="#9aa39a" />
          <rect x="6" y="29" width="48" height="25" rx="1.5" fill={accent} />
          {[33, 38, 43].map((y) => (
            <rect
              key={y}
              x="9"
              y={y}
              width="42"
              height="0.6"
              fill="#fff"
              opacity="0.6"
            />
          ))}
          <rect x="36" y="49" width="15" height="1.6" fill="#fff" />
          <rect x="6" y="59" width="18" height="1.6" fill="#9aa39a" />
          <rect x="6" y="63" width="14" height="1.2" fill="#c6ccc4" />
          <rect x="42" y="59" width="12" height="1.6" fill="#2b2f36" />
          <path
            d="M0 80H60V75C50 77 40 76 30 75C20 74 10 72 0 71Z"
            fill={secondary}
          />
          <path
            d="M0 80H60V73C50 74 40 76 30 76C20 76 10 77 0 78Z"
            fill={accent}
          />
        </>
      ) : id === "modern" ? (
        <>
          <circle
            cx="53"
            cy="3"
            r="15"
            fill="none"
            stroke={accent}
            strokeWidth="5"
          />
          <rect x="6" y="7" width="12" height="7" rx="1.5" fill={accent} />
          <rect x="6" y="24" width="14" height="1.6" fill="#9aa39a" />
          <rect x="6" y="29" width="48" height="4" rx="1.5" fill={accent} />
          {[36, 40, 44].map((y) => (
            <rect key={y} x="8" y={y} width="20" height="1.2" fill="#c6ccc4" />
          ))}
          <rect
            x="6"
            y="48"
            width="48"
            height="4"
            rx="1.5"
            fill={accent}
            opacity="0.2"
          />
          <rect
            x="6"
            y="56"
            width="24"
            height="10"
            rx="1.5"
            fill={accent}
            opacity="0.2"
          />
          <rect x="0" y="73" width="60" height="7" fill={accent} />
          <rect x="4" y="74.5" width="52" height="4" rx="2" fill={secondary} />
        </>
      ) : id === "executive" ? (
        <>
          <rect x="6" y="6" width="14" height="6" rx="1" fill={accent} />
          <rect x="38" y="6" width="16" height="4" fill={accent} />
          <rect x="6" y="15" width="20" height="1.6" rx="0.8" fill={accent} />
          <rect x="26" y="15.3" width="28" height="1" fill={secondary} />
          <rect x="6" y="27" width="48" height="4" rx="2" fill={accent} />
          {[35, 40, 45].map((y) => (
            <line
              key={y}
              x1="6"
              x2="54"
              y1={y}
              y2={y}
              stroke={secondary}
              strokeWidth="0.5"
              strokeDasharray="1 1"
            />
          ))}
          <rect x="36" y="48" width="18" height="4" rx="2" fill={accent} />
          <rect x="6" y="55" width="22" height="9" rx="1.5" fill={accent} />
          <polygon points="0,76 35,76 39,80 0,80" fill={accent} />
          <polygon points="36.5,76 39,76 43,80 40.5,80" fill={secondary} />
          <polygon points="40.5,76 60,76 60,80 44.5,80" fill={secondary} />
        </>
      ) : (
        <>
          <rect x="6" y="6" width="10" height="7" rx="1" fill={accent} />
          <rect x="6" y="15" width="18" height="2" fill="#9aa39a" />
          <rect x="36" y="6" width="18" height="4" fill={accent} />
          <rect x="6" y="21" width="48" height="0.8" fill={accent} />
          <rect x="6" y="28" width="48" height="4" fill="#e9eee6" />
          {[36, 41, 46].map((y) => (
            <rect key={y} x="6" y={y} width="48" height="0.5" fill="#dde2da" />
          ))}
          <rect x="34" y="52" width="20" height="5" fill={accent} />
          <rect x="6" y="62" width="30" height="1.5" fill="#c6ccc4" />
          <rect x="6" y="66" width="24" height="1.5" fill="#c6ccc4" />
        </>
      )}
    </svg>
  );
}

/** Template choice and the design fields it uses, for the business form. */
export function TemplateFields({
  form,
  update,
}: {
  form: Business;
  update: (key: keyof Business, value: string) => void;
}) {
  const { notify } = useData();
  const [previewing, setPreviewing] = useState(false);
  const [matching, setMatching] = useState(false);
  const template = templateOf(form);
  const color = (key: "accent" | "secondaryAccent", label: string) => (
    <Field label={label} size="sm">
      <ColorField value={form[key]} onChange={(hex) => update(key, hex)} />
    </Field>
  );
  const isDefault =
    form.accent.toUpperCase() === DEFAULT_COLOURS.primary &&
    (template === "classic" ||
      form.secondaryAccent.toUpperCase() === DEFAULT_COLOURS.secondary);
  async function matchLogo() {
    setMatching(true);
    const colours = await logoColours(form.logo).catch(() => null);
    setMatching(false);
    if (!colours) {
      notify(
        "No colours could be read from this logo (it may be black, white or grey).",
        true,
      );
      return;
    }
    update("accent", colours.primary);
    update("secondaryAccent", colours.secondary);
  }
  const text = (
    key: "signatoryName" | "signatoryTitle",
    label: string,
    max: number,
    hint?: string,
  ) => (
    <Field label={label} hint={hint} size="md">
      <input
        value={form[key]}
        maxLength={max}
        onChange={(e) => update(key, e.target.value)}
      />
    </Field>
  );
  return (
    <div className="template-fields">
      <div
        className="template-options"
        role="radiogroup"
        aria-label="Document template"
      >
        {DOCUMENT_TEMPLATES.map((t) => (
          <label
            key={t.id}
            className={`template-option ${template === t.id ? "selected" : ""}`}
          >
            <input
              type="radio"
              className="sr-only"
              name="document-template"
              value={t.id}
              checked={template === t.id}
              onChange={() => update("template", t.id)}
            />
            <Thumbnail
              id={t.id}
              accent={form.accent}
              secondary={form.secondaryAccent}
            />
            <span>
              <strong>{t.name}</strong>
            </span>
          </label>
        ))}
      </div>
      <div className="form-cols">
        {color("accent", "Primary colour")}
        {template !== "classic" && color("secondaryAccent", "Secondary colour")}
        {(template === "executive" || template === "wave") && (
          <>
            {text(
              "signatoryName",
              "Signatory name",
              60,
              "Signed in a handwriting style above the signature line. Leave empty to hide the signature.",
            )}
            {text("signatoryTitle", "Signatory title", 60)}
          </>
        )}
      </div>
      <div className="color-actions">
        {form.logo && (
          <Button
            type="button"
            variant="ghost"
            disabled={matching}
            onClick={() => void matchLogo()}
          >
            <Pipette size={16} />
            {matching ? "Reading logo…" : "Match logo colours"}
          </Button>
        )}
        {!isDefault && (
          <Button
            type="button"
            variant="ghost"
            onClick={() => {
              update("accent", DEFAULT_COLOURS.primary);
              update("secondaryAccent", DEFAULT_COLOURS.secondary);
            }}
          >
            <RotateCcw size={16} />
            Use default greys
          </Button>
        )}
      </div>
      <Button
        type="button"
        variant="secondary"
        onClick={() => setPreviewing(true)}
      >
        <Eye size={16} />
        Preview design
      </Button>
      <Modal
        open={previewing}
        onOpenChange={setPreviewing}
        title="Sample invoice"
        description="Fictional example data, shown in this business’s design. Nothing is saved."
        wide
      >
        {previewing && <DocumentPreview doc={sampleDocument(form)} />}
      </Modal>
    </div>
  );
}
