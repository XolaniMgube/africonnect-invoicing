/**
 * Every document template (on screen and in the PDF) prints the payment or
 * quotation terms and the notes. Runs over DOCUMENT_TEMPLATES, so a new
 * template must pass too.
 */
import "./pdf-stub";
import test from "node:test";
import assert from "node:assert/strict";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createFixtures } from "../src/data/fixtures";
import { blankDocument, dateLabel } from "../src/domain/documents";
import { closingSections, DOCUMENT_TEMPLATES } from "../src/domain/templates";
import type { BusinessDocument } from "../src/domain/types";
import { DocumentPreview } from "../src/features/document-preview";
import { DocumentPDF } from "../src/pdf/document-pdf";

/** The text of a react-pdf element tree (its components are plain functions). */
function pdfText(node: ReactNode): string {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return `${node}`;
  if (Array.isArray(node)) return node.map(pdfText).join(" ");
  const el = node as { type: unknown; props: { children?: ReactNode } };
  if (typeof el.type === "function")
    return pdfText((el.type as (p: unknown) => ReactNode)(el.props));
  return pdfText(el.props?.children);
}

function documentFor(
  template: string,
  kind: BusinessDocument["kind"],
): BusinessDocument {
  const business = createFixtures().businesses[0];
  const issuer = { ...business, logo: "", template } as typeof business;
  const doc = blankDocument(issuer, kind);
  doc.terms = "TERMS-TEXT-123";
  doc.notes = "NOTES-TEXT-456";
  doc.endDate = "2031-07-19";
  doc.lines = [
    {
      id: "l1",
      name: "Work",
      description: "",
      unit: "Item",
      quantity: 1,
      price: 100,
    },
  ];
  doc.snapshot = { issuer, customer: { ...doc.snapshot.customer } };
  return doc;
}

test("closing sections: terms then notes, only when filled in", () => {
  assert.deepEqual(
    closingSections({ kind: "invoice", terms: " Pay now ", notes: "" }),
    [{ id: "terms", title: "Payment terms", text: "Pay now" }],
  );
  assert.deepEqual(
    closingSections({
      kind: "quotation",
      terms: "Valid 7 days",
      notes: "Hi",
    }).map((s) => s.title),
    ["Quotation terms", "Notes"],
  );
  assert.deepEqual(
    closingSections({ kind: "invoice", terms: "", notes: "  " }),
    [],
  );
});

for (const { id } of DOCUMENT_TEMPLATES)
  for (const kind of ["invoice", "quotation"] as const)
    test(`${id} ${kind}: prints the terms and notes on screen and in the PDF`, () => {
      const doc = documentFor(id, kind);
      const title = kind === "invoice" ? /payment terms/i : /quotation terms/i;
      const html = renderToStaticMarkup(<DocumentPreview doc={doc} />);
      const pdf = pdfText(<DocumentPDF doc={doc} />);
      for (const [where, text] of [
        ["screen", html],
        ["PDF", pdf],
      ]) {
        assert.match(text, /TERMS-TEXT-123/, `${where}: terms`);
        assert.match(text, /NOTES-TEXT-456/, `${where}: notes`);
        assert.match(text, title, `${where}: terms heading`);
        assert.match(text, /notes/i, `${where}: notes heading`);
        assert.ok(
          text.indexOf("TERMS-TEXT-123") < text.indexOf("NOTES-TEXT-456"),
          `${where}: terms before notes`,
        );
        // Invoices print their due date; quotations don't.
        const due = new RegExp(`due date[^0-9]*${dateLabel(doc.endDate)}`, "i");
        if (kind === "invoice") assert.match(text, due, `${where}: due date`);
        else assert.doesNotMatch(text, /due date/i, `${where}: no due date`);
      }
    });
