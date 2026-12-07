/* eslint-disable jsx-a11y/alt-text -- React PDF Image is a PDF primitive, not a DOM image. */
import {
  Circle,
  Image,
  Page,
  Path,
  Rect,
  StyleSheet,
  Svg,
  Text,
  View,
} from "@react-pdf/renderer";
import type { BusinessDocument } from "@/domain/types";
import { calculate, dateLabel, money } from "@/domain/documents";
import { closingSections } from "@/domain/templates";
import { registerFonts } from "./executive-pdf";
import {
  MODERN_RING,
  MODERN_TITLE_RIGHT,
  modernAmounts,
  modernHeading,
  splitDescription,
  tint,
} from "./layout";

const PAGE_WIDTH = 595.28;
const PAGE_HEIGHT = 841.89;
const MARGIN = 44;
const BAR = 62;
const INK = "#1f2a3c";
const TEXT = "#45474d";
const MUTED = "#6b6f78";
const RING = MODERN_RING;
const TONES = { ink: INK, draft: "#9b691d" };

const s = StyleSheet.create({
  page: {
    paddingTop: MARGIN,
    // Reserves the contact bar on every page.
    paddingBottom: BAR + 30,
    paddingHorizontal: MARGIN,
    backgroundColor: "#fff",
    fontFamily: "Poppins",
    fontSize: 9,
    color: TEXT,
    lineHeight: 1.45,
  },
  ring: { position: "absolute", top: 0, left: 0 },
  watermark: {
    position: "absolute",
    top: 340,
    left: 0,
    right: 0,
    textAlign: "center",
    fontSize: 110,
    fontWeight: 700,
    color: "#d9a441",
    opacity: 0.12,
    transform: "rotate(-30deg)",
  },
  // Dynamic (render-prop) text is top-anchored with a fixed width, as in the
  // other templates: react-pdf can drop bottom-anchored dynamic content.
  runningHead: {
    position: "absolute",
    top: 18,
    left: MARGIN,
    right: MARGIN,
    textAlign: "right",
    fontSize: 7.5,
    color: MUTED,
  },
  pageNumber: {
    position: "absolute",
    top: PAGE_HEIGHT - BAR - 16,
    left: MARGIN,
    right: MARGIN,
    textAlign: "right",
    fontSize: 7,
    color: MUTED,
  },
  head: { height: 150 },
  logo: {
    maxWidth: 170,
    maxHeight: 110,
    objectFit: "contain",
    objectPositionX: 0,
  },
  brand: { width: 260, fontSize: 18, fontWeight: 700 },
  // Title lines inside the ring's hole (see `modernHeading`).
  titleLine: {
    position: "absolute",
    right: PAGE_WIDTH - MODERN_TITLE_RIGHT,
    width: 220,
    textAlign: "right",
    lineHeight: 1,
  },
  label: {
    fontSize: 10.5,
    fontWeight: 700,
    letterSpacing: 1.4,
    marginBottom: 4,
  },
  customer: { fontSize: 10, fontWeight: 600, marginBottom: 2 },
  muted: { color: MUTED, fontSize: 8.5 },
  tableHead: {
    flexDirection: "row",
    marginTop: 16,
    marginBottom: 8,
    paddingVertical: 10,
    borderRadius: 10,
    color: "#fff",
    fontSize: 10,
    fontWeight: 600,
    letterSpacing: 1.4,
  },
  row: { flexDirection: "row", paddingVertical: 8, fontWeight: 600 },
  desc: { width: "47%", paddingLeft: 18, paddingRight: 8 },
  // Headings and values start at the same left edge in each column.
  qty: { width: "15%", paddingHorizontal: 6 },
  price: { width: "19%", paddingHorizontal: 6 },
  total: { width: "19%", paddingHorizontal: 6 },
  breakdown: {
    flexDirection: "row",
    paddingVertical: 1.5,
    fontSize: 9,
    color: MUTED,
  },
  grand: {
    flexDirection: "row",
    marginTop: 6,
    paddingVertical: 10,
    borderRadius: 10,
    fontSize: 11,
    fontWeight: 600,
  },
  // Labels sit under the Price column (or end beside Total when prices are
  // hidden); amounts under Total.
  sumLabel: { width: "19%", paddingHorizontal: 6 },
  sumLabelWide: { width: "34%", textAlign: "right", paddingRight: 10 },
  bank: {
    width: "52%",
    marginTop: 26,
    paddingVertical: 16,
    paddingHorizontal: 18,
    borderRadius: 10,
    fontSize: 8.5,
    lineHeight: 1.5,
  },
  bankTitle: {
    fontSize: 10,
    fontWeight: 700,
    letterSpacing: 1,
    marginBottom: 8,
  },
  strong: { fontWeight: 700 },
  closingRow: { flexDirection: "row", gap: 24, alignItems: "flex-start" },
  notesTitle: {
    fontSize: 9.5,
    fontWeight: 700,
    letterSpacing: 0.8,
    marginBottom: 4,
  },
  bar: {
    position: "absolute",
    top: PAGE_HEIGHT - BAR,
    left: 0,
    width: PAGE_WIDTH,
    height: BAR,
  },
  pill: {
    position: "absolute",
    top: 12,
    left: 39,
    right: 39,
    height: 38,
    borderRadius: 19,
    flexDirection: "row",
    justifyContent: "space-around",
    alignItems: "center",
    paddingHorizontal: 16,
  },
  contact: { flexDirection: "row", alignItems: "center" },
  contactText: { marginLeft: 7, color: "#fff", fontSize: 8.5, maxLines: 1 },
});

/** Lucide-style line icons (24×24) for the contact bar. */
function Icon({ name, color }: { name: string; color: string }) {
  const line = {
    stroke: color,
    strokeWidth: 2,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    fill: "none",
  };
  return (
    <Svg width={12} height={12} viewBox="0 0 24 24">
      {name === "web" && (
        <>
          <Circle cx={12} cy={12} r={10} {...line} />
          <Path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20" {...line} />
          <Path d="M2 12h20" {...line} />
        </>
      )}
      {name === "phone" && (
        <Path
          d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"
          {...line}
        />
      )}
      {name === "mail" && (
        <>
          <Rect x={2} y={4} width={20} height={16} rx={2} {...line} />
          <Path d="M22 7l-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7" {...line} />
        </>
      )}
    </Svg>
  );
}

/** The Modern template as an A4 page set; mirrors `ModernPreview`. */
export function ModernPage({ doc }: { doc: BusinessDocument }) {
  registerFonts();
  const { issuer, customer } = doc.snapshot;
  const main = issuer.accent;
  const light = tint(main, 0.16);
  const prices = doc.showItemPrices !== false;
  const desc = prices ? s.desc : { ...s.desc, width: "66%" };
  const totals = calculate(doc.lines, doc.taxRate, doc.discountAmount);
  const invoice = doc.kind === "invoice";
  const word = invoice ? "Invoice" : "Quotation";
  const draft = doc.status === "draft";
  const hasBank =
    invoice && [issuer.bank, issuer.accountNumber].some((v) => v.trim());
  const contacts = (
    [
      ["web", issuer.website],
      ["phone", issuer.phone],
      ["mail", issuer.email],
    ] as const
  ).filter(([, text]) => text.trim());
  const labelStyle = prices ? s.sumLabel : s.sumLabelWide;
  const { statement } = doc;
  const sumRow = (label: string, value: string) => (
    <View key={label} style={s.breakdown}>
      <View style={{ flexGrow: 1 }} />
      <Text style={labelStyle}>{label}</Text>
      <Text style={s.total}>{value}</Text>
    </View>
  );
  return (
    <Page size="A4" style={s.page} wrap>
      {/* Not fixed: the ring is on the first page only. */}
      <Svg
        style={s.ring}
        width={PAGE_WIDTH}
        height={RING.y + RING.r + RING.width}
        viewBox={`0 0 ${PAGE_WIDTH} ${RING.y + RING.r + RING.width}`}
      >
        <Circle
          cx={RING.x}
          cy={RING.y}
          r={RING.r}
          stroke={main}
          strokeWidth={RING.width}
          fill="none"
        />
      </Svg>
      {draft && (
        <Text fixed style={s.watermark}>
          DRAFT
        </Text>
      )}
      <Text
        fixed
        style={s.runningHead}
        render={({ pageNumber }) =>
          pageNumber > 1
            ? `${issuer.name} · ${word.toUpperCase()} ${doc.number || "DRAFT"} (continued)`
            : ""
        }
      />
      <Text
        fixed
        style={s.pageNumber}
        render={({ pageNumber, totalPages }) =>
          totalPages > 1 ? `Page ${pageNumber} of ${totalPages}` : ""
        }
      />
      <View fixed style={{ ...s.bar, backgroundColor: main }}>
        <View style={{ ...s.pill, backgroundColor: issuer.secondaryAccent }}>
          {contacts.map(([icon, text]) => (
            <View key={icon} style={s.contact}>
              <Icon name={icon} color={main} />
              <Text style={s.contactText}>{text}</Text>
            </View>
          ))}
        </View>
      </View>

      {/* Not fixed: first page only, like the ring. */}
      {modernHeading(doc).map((line) => (
        <Text
          key={line.text}
          style={{
            ...s.titleLine,
            top: line.top,
            fontSize: line.size,
            fontWeight: line.weight,
            letterSpacing: line.tone === "main" ? 0.6 : 0,
            color: line.tone === "main" ? main : TONES[line.tone],
          }}
        >
          {line.text}
        </Text>
      ))}
      <View style={s.head}>
        {issuer.logo ? (
          <Image src={issuer.logo} style={s.logo} />
        ) : (
          <Text style={{ ...s.brand, color: main }}>{issuer.name}</Text>
        )}
      </View>

      <View style={{ marginTop: 16 }}>
        <Text style={s.label}>{word.toUpperCase()} TO:</Text>
        <Text style={s.customer}>{customer.name}</Text>
        {customer.contact && (
          <Text style={s.muted}>Attn: {customer.contact}</Text>
        )}
        {customer.address && <Text style={s.muted}>{customer.address}</Text>}
        {customer.phone && <Text style={s.muted}>{customer.phone}</Text>}
        {customer.email && <Text style={s.muted}>{customer.email}</Text>}
        {customer.registration && (
          <Text style={s.muted}>Registration: {customer.registration}</Text>
        )}
        {customer.vat && (
          <Text style={s.muted}>Tax number: {customer.vat}</Text>
        )}
        {doc.kind === "invoice" && (
          <Text style={{ marginTop: 4 }}>
            Due Date : {dateLabel(doc.endDate)}
          </Text>
        )}
        {doc.sourceQuotationNumber && (
          <Text style={{ marginTop: doc.kind === "invoice" ? 0 : 4 }}>
            Quotation Ref : {doc.sourceQuotationNumber}
          </Text>
        )}
      </View>

      <View>
        {/* `fixed` repeats the heading on each page the table continues onto. */}
        <View style={{ ...s.tableHead, backgroundColor: main }} fixed>
          <Text style={desc}>ITEM DESCRIPTION</Text>
          <Text style={s.qty}>QTY</Text>
          {prices && <Text style={s.price}>PRICE</Text>}
          <Text style={s.total}>TOTAL</Text>
        </View>
        {doc.lines.flatMap((line) => {
          const amounts = modernAmounts(line, prices);
          return splitDescription(line.description).map(
            (description, index) => (
              <View key={`${line.id}-${index}`} style={s.row} wrap={false}>
                <View style={desc}>
                  <Text>{index ? `${line.name} (continued)` : line.name}</Text>
                  {description && (
                    <Text style={{ ...s.muted, fontWeight: 400 }}>
                      {description}
                    </Text>
                  )}
                </View>
                <Text style={s.qty}>
                  {index
                    ? ""
                    : `${line.quantity}${line.unit && line.unit !== "Item" ? ` ${line.unit}` : ""}`}
                </Text>
                {prices && (
                  <Text style={s.price}>{index ? "" : amounts.price}</Text>
                )}
                <Text style={s.total}>{index ? "" : amounts.total}</Text>
              </View>
            ),
          );
        })}
      </View>

      <View style={{ marginTop: 6 }} wrap={false}>
        {doc.discountAmount > 0 || doc.taxRate > 0 ? (
          <>
            {sumRow("Subtotal", money(totals.subtotal))}
            {doc.discountAmount > 0 &&
              sumRow("Discount", `-${money(doc.discountAmount)}`)}
            {doc.taxRate > 0 &&
              sumRow(`VAT (${doc.taxRate}%)`, money(totals.tax))}
          </>
        ) : null}
        <View style={{ ...s.grand, backgroundColor: light }}>
          <View style={{ flexGrow: 1 }} />
          <Text style={{ ...labelStyle, letterSpacing: 0.6 }}>GRAND TOTAL</Text>
          <Text style={s.total}>{money(totals.total)}</Text>
        </View>
        {statement && (
          <>
            <View style={{ marginTop: 10 }}>
              {statement.payments.map((p, i) => (
                <View key={i}>
                  {sumRow(`Paid ${dateLabel(p.paidOn)}`, `-${money(p.amount)}`)}
                </View>
              ))}
              {sumRow("Amount paid", money(statement.paid))}
            </View>
            <View style={{ ...s.grand, backgroundColor: light }}>
              <View style={{ flexGrow: 1 }} />
              <Text style={{ ...labelStyle, letterSpacing: 0.6 }}>
                BALANCE DUE
              </Text>
              <Text style={s.total}>{money(statement.balance)}</Text>
            </View>
          </>
        )}
      </View>

      {/* Banking card, with the terms and notes beside it. */}
      <View style={s.closingRow}>
        {hasBank && (
          <View style={{ ...s.bank, backgroundColor: light }} wrap={false}>
            <Text style={s.bankTitle}>BANKING DETAILS:</Text>
            {(
              [
                ["Bank Name", issuer.bank],
                ["Acc Holder", issuer.accountName],
                ["Acc Number", issuer.accountNumber],
                ["Branch Code", issuer.branch],
                ["Reference", doc.originalNumber ?? (doc.number || "Draft")],
              ] as const
            )
              .filter(([, value]) => value.trim())
              .map(([label, value]) => (
                <Text key={label}>
                  {label} : <Text style={s.strong}>{value}</Text>
                </Text>
              ))}
          </View>
        )}
        {closingSections(doc).length > 0 && (
          <View style={{ flex: 1, marginTop: hasBank ? 26 : 28 }}>
            {closingSections(doc).map((section) => (
              <View key={section.id} style={{ marginBottom: 10 }}>
                {/* Keeps the heading with at least a line of its text. */}
                <Text style={s.notesTitle} minPresenceAhead={24}>
                  {section.title.toUpperCase()}
                </Text>
                <Text style={{ color: MUTED, fontSize: 8.5 }}>
                  {section.text}
                </Text>
              </View>
            ))}
          </View>
        )}
      </View>
    </Page>
  );
}
