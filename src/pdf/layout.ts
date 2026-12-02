/** Pure layout helpers for the PDF template (kept free of react-pdf so they can be unit tested). */
import { calculate, dateLabel, money } from "../domain/documents";
import type { LineItem } from "../domain/types";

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
