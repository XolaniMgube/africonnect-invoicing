import Image from "next/image";
import type { BusinessDocument } from "@/domain/types";
import { money } from "@/domain/documents";
import { closingSections } from "@/domain/templates";
import {
  modernAmounts,
  tint,
  WAVE,
  WAVE_HEIGHT,
  WAVE_WIDTH,
  waveContent,
  waveFlipped,
  waveNumber,
} from "@/pdf/layout";

/** The top wave, or the bottom one turned upside down (PDF coordinates). */
function WaveBand({ bottom }: { bottom?: boolean }) {
  const path = (d: string) => (bottom ? waveFlipped(d) : d);
  return (
    <svg
      className={bottom ? "wave-band bottom" : "wave-band"}
      viewBox={`0 0 ${WAVE_WIDTH} ${WAVE_HEIGHT}`}
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <path d={path(WAVE.back)} fill="var(--wave-second)" />
      <path d={path(WAVE.front)} fill="var(--wave-main)" />
      <path d={path(WAVE.edge)} stroke="#fff" strokeWidth={3} fill="none" />
    </svg>
  );
}

/**
 * The Wave template on screen. It mirrors `src/pdf/wave-pdf.tsx`: same data,
 * labels, sections and calculations (`waveContent`).
 */
export function WavePreview({ doc }: { doc: BusinessDocument }) {
  const { issuer, customer } = doc.snapshot;
  const prices = doc.showItemPrices !== false;
  const draft = doc.status === "draft";
  const { word, issuerLines, customerLines, meta, sums, bank } =
    waveContent(doc);
  const sections = closingSections(doc);
  const signatory = issuer.signatoryName.trim();
  return (
    <article
      className={`document-paper wave-paper ${draft ? "is-draft" : ""} ${prices ? "" : "no-prices"}`}
      style={
        {
          "--wave-main": issuer.accent,
          "--wave-second": issuer.secondaryAccent,
          "--wave-line": tint(issuer.accent, 0.62),
          "--wave-soft": tint(issuer.accent, 0.3),
        } as React.CSSProperties
      }
      aria-label={`${word} preview`}
    >
      <WaveBand />
      <WaveBand bottom />
      {draft && (
        <span className="paper-watermark" aria-hidden="true">
          DRAFT
        </span>
      )}
      <header className="wave-head">
        <div className="wave-brand">
          {issuer.logo ? (
            <>
              <Image
                className="wave-logo"
                src={issuer.logo}
                alt={`${issuer.name} logo`}
                width={240}
                height={92}
                unoptimized
              />
              <strong>{issuer.name}</strong>
            </>
          ) : (
            <strong className="wave-name">{issuer.name}</strong>
          )}
          {issuerLines.map((text) => (
            <p key={text}>{text}</p>
          ))}
        </div>
        <h2 className={`wave-title ${doc.kind}`}>{word.toUpperCase()}</h2>
      </header>
      <section className="wave-parties">
        <div>
          <h3>ISSUED TO:</h3>
          <strong>{customer.name || "Select a customer"}</strong>
          {customerLines.map((text) => (
            <p key={text} className="preserve-lines">
              {text}
            </p>
          ))}
        </div>
        <dl>
          {meta.map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
          {draft && <span className="draft-stamp">DRAFT · NOT ISSUED</span>}
        </dl>
      </section>
      <div className="wave-box">
        <table className="wave-table">
          <thead>
            <tr>
              <th>No.</th>
              <th>Item description</th>
              {prices && <th>Price</th>}
              <th>Qty</th>
              <th>Subtotal</th>
            </tr>
          </thead>
          <tbody>
            {doc.lines.map((l, i) => {
              const amounts = Number.isFinite(l.price)
                ? modernAmounts(l, prices)
                : { price: "—", total: money(0) };
              return (
                <tr key={l.id}>
                  <td>{waveNumber(i)}</td>
                  <td>
                    {l.name || "Untitled item"}
                    {l.description && (
                      <p className="preserve-lines">{l.description}</p>
                    )}
                  </td>
                  {prices && <td>{amounts.price}</td>}
                  <td>
                    {Number.isFinite(l.quantity) ? l.quantity : "—"}
                    {l.unit && l.unit !== "Item" && ` ${l.unit}`}
                  </td>
                  <td>{amounts.total}</td>
                </tr>
              );
            })}
            {!doc.lines.length && (
              <tr>
                <td colSpan={prices ? 5 : 4} className="wave-empty">
                  No line items yet.
                </td>
              </tr>
            )}
          </tbody>
        </table>
        <div className="wave-sums">
          {sums.map((row) => (
            <div key={row.label} className={row.total ? "wave-grand" : ""}>
              <span>{row.label}</span>
              <span>{row.value}</span>
            </div>
          ))}
        </div>
      </div>
      {bank.length > 0 && (
        <div className="wave-pay">
          <strong>Payment Information</strong>
          <dl>
            {bank.map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}
      {/* The signature, on its line, ends the document (beside the terms
          and notes, as in the PDF). */}
      <div className="wave-end">
        <div>
          {sections.map((section) => (
            <div key={section.id} className="wave-note">
              <strong>{section.title}</strong>
              <p className="preserve-lines">{section.text}</p>
            </div>
          ))}
        </div>
        {signatory && (
          <div className="wave-signature">
            <span className="wave-sign">{signatory}</span>
            {issuer.signatoryTitle.trim() && (
              <small>{issuer.signatoryTitle}</small>
            )}
          </div>
        )}
      </div>
    </article>
  );
}
