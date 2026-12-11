/** Pure layout helpers for the PDF template (kept free of react-pdf so they can be unit tested). */
import { calculate, dateLabel, money } from "../domain/documents";
import type { BusinessDocument, LineItem } from "../domain/types";

export const DESCRIPTION_CHUNK = 600;

/**
 * Splits very long descriptions at paragraph or word boundaries so each table
 * row stays small enough to be kept together on one page. Short text is
 * returned unchanged as a single part.
 */
export function splitDescription(text: string, max = DESCRIPTION_CHUNK) {
  const parts: string[] = [];
  let rest = text.trim();
  while (rest.length > max) {
    let cut = rest.lastIndexOf("\n", max);
    if (cut < max / 2) cut = rest.lastIndexOf(" ", max);
    if (cut < max / 2) cut = max;
    parts.push(rest.slice(0, cut).trimEnd());
    rest = rest.slice(cut).trimStart();
  }
  parts.push(rest);
  return parts;
}

/** `hex` mixed with white; `amount` is the share of the colour (0–1). */
export function tint(hex: string, amount: number) {
  const value = /^#([a-f\d]{6})$/i.exec(hex)?.[1] ?? "000000";
  return `#${[0, 2, 4]
    .map((i) => {
      const c = parseInt(value.slice(i, i + 2), 16);
      return Math.round(255 - (255 - c) * amount)
        .toString(16)
        .padStart(2, "0");
    })
    .join("")}`;
}

/**
 * Price and total cells. A free line (price 0) reads “Included” and “*”, or
 * “Included” in the total column when prices are hidden.
 */
export function modernAmounts(line: LineItem, prices: boolean) {
  return line.price === 0
    ? { price: "Included", total: prices ? "*" : "Included" }
    : { price: money(line.price), total: money(calculate([line], 0).total) };
}

/**
 * Modern template: the ring behind the title, in PDF points (A4 is
 * 595.28 × 841.89). Measured from the Lumina Cube design: centre near the
 * top-right corner, partly off the page, with the title inside the hole.
 */
export const MODERN_RING = { x: 502, y: 29, r: 146, width: 48 };
/**
 * Right edge of the title lines, inside the ring’s hole: the page margin, in
 * line with the table, which leaves the most room for long numbers.
 */
export const MODERN_TITLE_RIGHT = 551;

/**
 * The title lines inside the ring, top to bottom: `top` is the top of each
 * line in points. Shared by the PDF and the on-screen preview.
 */
export function modernHeading(doc: {
  kind: "invoice" | "quotation";
  number: string;
  date: string;
  status: string;
  snapshot: { issuer: { registration: string } };
}) {
  const invoice = doc.kind === "invoice";
  const word = invoice ? "Invoice" : "Quotation";
  const lines: {
    text: string;
    size: number;
    weight: 400 | 700;
    tone: "main" | "ink" | "draft";
    top: number;
  }[] = [
    {
      text: word.toUpperCase(),
      // QUOTATION is longer, so smaller, to stay inside the hole.
      size: invoice ? 26 : 22,
      weight: 700,
      tone: "main",
      top: invoice ? 34 : 38,
    },
  ];
  let top = 72;
  const add = (text: string, extra: Partial<(typeof lines)[number]> = {}) => {
    lines.push({ text, size: 10, weight: 400, tone: "ink", top, ...extra });
    top += 15;
  };
  const reg = doc.snapshot.issuer.registration.trim();
  if (reg) add(`Reg No : ${reg}`);
  add(`${word} No : ${doc.number || "Assigned on issue"}`);
  add(`Date: ${dateLabel(doc.date)}`);
  if (doc.status === "draft")
    add("DRAFT · NOT ISSUED", { size: 8, weight: 700, tone: "draft" });
  return lines;
}

/**
 * Wave template: the band at the top of the first page, in PDF points
 * (A4 width; `WAVE_HEIGHT` tall). `back` is the secondary colour, `front`
 * the primary colour over it, and `edge` the white line along the front's
 * curve. The bottom band is the same shapes turned upside down
 * (`waveFlipped`). Shared by the PDF and the on-screen preview.
 */
export const WAVE_WIDTH = 595.28;
export const WAVE_HEIGHT = 80;
export const WAVE = {
  back: "M0,0 L595.28,0 L595.28,80 C540,62 470,44 390,34 C310,24 200,22 0,28 Z",
  front: "M0,0 L595.28,0 L595.28,10 C520,34 420,48 300,50 C190,52 90,46 0,58 Z",
  edge: "M595.28,10 C520,34 420,48 300,50 C190,52 90,46 0,58",
};
/** A wave path turned upside down (rotated 180°), for the bottom band. */
export function waveFlipped(path: string) {
  return path.replace(
    /(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/g,
    (_, x: string, y: string) =>
      `${+(WAVE_WIDTH - +x).toFixed(2)},${+(WAVE_HEIGHT - +y).toFixed(2)}`,
  );
}
/** "1" → "01.": the Wave table's line numbers. */
export const waveNumber = (index: number) =>
  `${String(index + 1).padStart(2, "0")}.`;

type WaveDoc = Pick<
  BusinessDocument,
  | "kind"
  | "number"
  | "date"
  | "endDate"
  | "status"
  | "lines"
  | "taxRate"
  | "discountAmount"
  | "sourceQuotationNumber"
  | "originalNumber"
  | "statement"
  | "snapshot"
>;

/**
 * What the Wave template prints, worked out once for the PDF and the
 * preview: the issuer's contact lines (the design has none, so they sit
 * under the logo), the customer lines, the number and dates, the rows
 * under the table and the payment information.
 */
export function waveContent(doc: WaveDoc) {
  const { issuer, customer } = doc.snapshot;
  const invoice = doc.kind === "invoice";
  const word = invoice ? "Invoice" : "Quotation";
  const totals = calculate(doc.lines, doc.taxRate, doc.discountAmount);
  const filled = (lines: (string | false | undefined)[]) =>
    lines.filter((line): line is string => !!line && !!line.trim());
  const issuerLines = filled([
    issuer.address
      .split(/\n+/)
      .map((part) => part.trim())
      .filter(Boolean)
      .join(", "),
    filled([issuer.phone, issuer.email]).join("  ·  "),
    issuer.website,
    filled([
      issuer.registration && `Reg. ${issuer.registration}`,
      issuer.vat && `VAT ${issuer.vat}`,
    ]).join("  ·  "),
  ]);
  const customerLines = filled([
    customer.contact && `Attn: ${customer.contact}`,
    customer.address,
    customer.phone,
    customer.email,
    customer.registration && `Registration: ${customer.registration}`,
    customer.vat && `Tax number: ${customer.vat}`,
  ]);
  const meta: [string, string][] = [
    [`${word.toUpperCase()} NO:`, doc.number || "Assigned on issue"],
    ["DATE:", dateLabel(doc.date)],
  ];
  if (invoice) meta.push(["DUE DATE:", dateLabel(doc.endDate)]);
  if (doc.sourceQuotationNumber)
    meta.push(["QUOTATION REF:", doc.sourceQuotationNumber]);
  const sums: { label: string; value: string; total?: boolean }[] = [];
  if (doc.discountAmount > 0 || doc.taxRate > 0) {
    sums.push({ label: "Subtotal", value: money(totals.subtotal) });
    if (doc.discountAmount > 0)
      sums.push({ label: "Discount", value: `-${money(doc.discountAmount)}` });
    if (doc.taxRate > 0)
      sums.push({ label: `VAT (${doc.taxRate}%)`, value: money(totals.tax) });
  }
  sums.push({ label: "GRAND TOTAL", value: money(totals.total), total: true });
  if (doc.statement) {
    for (const p of doc.statement.payments)
      sums.push({
        label: `Paid ${dateLabel(p.paidOn)}`,
        value: `-${money(p.amount)}`,
      });
    sums.push({ label: "Amount paid", value: money(doc.statement.paid) });
    sums.push({
      label: "BALANCE DUE",
      value: money(doc.statement.balance),
      total: true,
    });
  }
  const hasBank =
    invoice && [issuer.bank, issuer.accountNumber].some((v) => v.trim());
  const bank: [string, string][] = hasBank
    ? (
        [
          ["Bank", issuer.bank],
          ["Name", issuer.accountName],
          ["Account", issuer.accountNumber],
          ["Branch", issuer.branch],
          ["Reference", doc.originalNumber ?? (doc.number || "Draft")],
        ] as [string, string][]
      ).filter(([, value]) => value.trim())
    : [];
  return { word, issuerLines, customerLines, meta, sums, bank };
}
