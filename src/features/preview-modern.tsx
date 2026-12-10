import Image from "next/image";
import { Globe, Mail, Phone } from "lucide-react";
import type { BusinessDocument } from "@/domain/types";
import { calculate, dateLabel, money } from "@/domain/documents";
import { closingSections } from "@/domain/templates";
import {
  MODERN_RING as RING,
  MODERN_TITLE_RIGHT,
  modernAmounts,
  modernHeading,
} from "@/pdf/layout";

/** A4 width in points: the crown is drawn in the PDF's coordinates. */
const PAGE_WIDTH = 595.28;
const CROWN_HEIGHT = RING.y + RING.r + RING.width / 2 + 1;
/** Baseline of a line whose top is `top` (Poppins, line height 1). */
const baseline = (top: number, size: number) => top + size * 0.85;

/**
 * The Modern template on screen. It mirrors `src/pdf/modern-pdf.tsx`: same
 * data, labels, sections and calculations.
 */
export function ModernPreview({ doc }: { doc: BusinessDocument }) {
  const { issuer, customer } = doc.snapshot;
  const prices = doc.showItemPrices !== false;
  const totals = calculate(doc.lines, doc.taxRate, doc.discountAmount);
  const invoice = doc.kind === "invoice";
  const draft = doc.status === "draft";
  const word = invoice ? "Invoice" : "Quotation";
  const { statement } = doc;
  const heading = modernHeading(doc);
  const hasBank =
    invoice && [issuer.bank, issuer.accountNumber].some((v) => v.trim());
  const bank = (
    [
      ["Bank Name", issuer.bank],
      ["Acc Holder", issuer.accountName],
      ["Acc Number", issuer.accountNumber],
      ["Branch Code", issuer.branch],
      ["Reference", doc.originalNumber ?? (doc.number || "Draft")],
    ] as const
  ).filter(([, value]) => value.trim());
  const contacts = (
    [
      [Globe, "Website", issuer.website],
      [Phone, "Phone", issuer.phone],
      [Mail, "Email", issuer.email],
    ] as const
  ).filter(([, , text]) => text.trim());
  const sumRow = (label: string, value: string) => (
    <div key={label}>
      <span>{label}</span>
      <span>{value}</span>
    </div>
  );
  return (
    <article
      className={`document-paper mod-paper ${draft ? "is-draft" : ""} ${prices ? "" : "no-prices"}`}
      style={
        {
          "--mod-main": issuer.accent,
          "--mod-second": issuer.secondaryAccent,
        } as React.CSSProperties
      }
      aria-label={`${word} preview`}
    >
      {/* Ring and title lines, scaled with the paper like the PDF page. */}
      <svg
        className="mod-crown"
        viewBox={`0 0 ${PAGE_WIDTH} ${CROWN_HEIGHT}`}
        preserveAspectRatio="xMinYMin meet"
      >
        <circle
          cx={RING.x}
          cy={RING.y}
          r={RING.r}
          fill="none"
          stroke="var(--mod-main)"
          strokeWidth={RING.width}
        />
        {heading.map((line) => (
          <text
            key={line.text}
            x={MODERN_TITLE_RIGHT}
            y={baseline(line.top, line.size)}
            textAnchor="end"
            fontSize={line.size}
            fontWeight={line.weight}
            letterSpacing={line.tone === "main" ? 0.6 : 0}
            className={`tone-${line.tone}`}
          >
            {line.text}
          </text>
        ))}
      </svg>
      {draft && (
        <span className="paper-watermark" aria-hidden="true">
          DRAFT
        </span>
      )}
      <header className="mod-head">
        <div className="mod-brand">
          {issuer.logo ? (
            <Image
              className="mod-logo"
              src={issuer.logo}
              alt={`${issuer.name} logo`}
              width={240}
              height={160}
              unoptimized
            />
          ) : (
            <strong>{issuer.name}</strong>
          )}
        </div>
        {/* Phones: the same lines as text, without the ring. */}
        <div className="mod-title">
          <h2>{heading[0].text}</h2>
          {heading.slice(1).map((line) =>
            line.tone === "draft" ? (
              <span key={line.text} className="draft-stamp">
                {line.text}
              </span>
            ) : (
              <p key={line.text}>{line.text}</p>
            ),
          )}
        </div>
      </header>
      <section className="mod-to">
        <h3>{word.toUpperCase()} TO:</h3>
        <strong>{customer.name || "Select a customer"}</strong>
        {customer.contact && <p>Attn: {customer.contact}</p>}
        {customer.address && (
          <p className="preserve-lines">{customer.address}</p>
        )}
        {customer.phone && <p>{customer.phone}</p>}
        {customer.email && <p>{customer.email}</p>}
        {customer.registration && <p>Registration: {customer.registration}</p>}
        {customer.vat && <p>Tax number: {customer.vat}</p>}
        {doc.kind === "invoice" && (
          <p className="mod-ref">Due Date : {dateLabel(doc.endDate)}</p>
        )}
        {doc.sourceQuotationNumber && (
          <p className="mod-ref">Quotation Ref : {doc.sourceQuotationNumber}</p>
        )}
      </section>
      <table className="mod-table">
        <thead>
          <tr>
            <th>Item description</th>
            <th>Qty</th>
            {prices && <th>Price</th>}
            <th>Total</th>
          </tr>
        </thead>
        <tbody>
          {doc.lines.map((l) => {
            const amounts = Number.isFinite(l.price)
              ? modernAmounts(l, prices)
              : { price: "—", total: money(0) };
            return (
              <tr key={l.id}>
                <td>
                  {l.name || "Untitled item"}
                  {l.description && (
                    <p className="preserve-lines">{l.description}</p>
                  )}
                </td>
                <td>
                  {Number.isFinite(l.quantity) ? l.quantity : "—"}
                  {l.unit && l.unit !== "Item" && ` ${l.unit}`}
                </td>
                {prices && <td>{amounts.price}</td>}
                <td>{amounts.total}</td>
              </tr>
            );
          })}
          {!doc.lines.length && (
            <tr>
              <td colSpan={prices ? 4 : 3} className="mod-empty">
                No line items yet.
              </td>
            </tr>
          )}
        </tbody>
      </table>
      <div className="mod-summary">
        {(doc.discountAmount > 0 || doc.taxRate > 0) && (
          <>
            {sumRow("Subtotal", money(totals.subtotal))}
            {doc.discountAmount > 0 &&
              sumRow("Discount", `−${money(doc.discountAmount)}`)}
            {doc.taxRate > 0 &&
              sumRow(`VAT (${doc.taxRate}%)`, money(totals.tax))}
          </>
        )}
        <div className="mod-grand">
          <span>GRAND TOTAL</span>
          <strong>{money(totals.total)}</strong>
        </div>
        {statement && (
          <>
            <div className="mod-payments-gap" aria-hidden="true" />
            {statement.payments.map((p, i) => (
              <div key={i}>
                <span>Paid {dateLabel(p.paidOn)}</span>
                <span>−{money(p.amount)}</span>
              </div>
            ))}
            {sumRow("Amount paid", money(statement.paid))}
            <div className="mod-grand">
              <span>BALANCE DUE</span>
              <strong>{money(statement.balance)}</strong>
            </div>
          </>
        )}
      </div>
      {/* Banking card, with the terms and notes beside it. */}
      <div className="mod-closing">
        {hasBank && (
          <div className="mod-bank">
            <strong>BANKING DETAILS:</strong>
            {bank.map(([label, value]) => (
              <p key={label}>
                {label} : <b>{value}</b>
              </p>
            ))}
          </div>
        )}
        {closingSections(doc).length > 0 && (
          <div className="mod-notes">
            {closingSections(doc).map((section) => (
              <div key={section.id}>
                <strong>{section.title.toUpperCase()}</strong>
                <p className="preserve-lines">{section.text}</p>
              </div>
            ))}
          </div>
        )}
      </div>
      <footer className="mod-bar">
        <div>
          {contacts.map(([Icon, label, text]) => (
            <span key={label}>
              <Icon size={16} aria-label={label} />
              {text}
            </span>
          ))}
        </div>
      </footer>
    </article>
  );
}
