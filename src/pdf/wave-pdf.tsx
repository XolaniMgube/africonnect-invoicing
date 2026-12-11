/* eslint-disable jsx-a11y/alt-text -- React PDF Image is a PDF primitive, not a DOM image. */
import {
  Image,
  Page,
  Path,
  StyleSheet,
  Svg,
  Text,
  View,
} from "@react-pdf/renderer";
import type { BusinessDocument } from "@/domain/types";
import { closingSections } from "@/domain/templates";
import { registerFonts } from "./executive-pdf";
import {
  modernAmounts,
  splitDescription,
  tint,
  WAVE,
  WAVE_HEIGHT,
  WAVE_WIDTH,
  waveContent,
  waveFlipped,
  waveNumber,
} from "./layout";

const PAGE_HEIGHT = 841.89;
const MARGIN = 40;
const INK = "#1f2a3c";
const TEXT = "#45474d";
const MUTED = "#6b6f78";

const s = StyleSheet.create({
  page: {
    paddingTop: 44,
    // Reserves the bottom wave on every page.
    paddingBottom: WAVE_HEIGHT + 22,
    paddingHorizontal: MARGIN,
    backgroundColor: "#fff",
    fontFamily: "Poppins",
    fontSize: 9,
    color: TEXT,
    lineHeight: 1.45,
  },
  wave: { position: "absolute", left: 0 },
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
  // Dynamic text is top-anchored with a fixed width, as in the other templates.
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
    top: PAGE_HEIGHT - WAVE_HEIGHT - 18,
    left: MARGIN,
    right: MARGIN,
    textAlign: "right",
    fontSize: 7,
    color: MUTED,
  },
  head: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    // Clear of the top wave.
    marginTop: 42,
  },
  brand: { width: "58%" },
  logo: {
    maxWidth: 170,
    maxHeight: 64,
    objectFit: "contain",
    objectPositionX: 0,
    marginBottom: 6,
  },
  brandName: { fontSize: 11, fontWeight: 700, color: INK },
  brandNameLarge: { fontSize: 18, fontWeight: 700, lineHeight: 1.2 },
  brandLine: { fontSize: 8, color: MUTED, lineHeight: 1.4 },
  title: {
    width: "42%",
    textAlign: "right",
    fontWeight: 700,
    color: INK,
    lineHeight: 1,
    letterSpacing: 0.5,
  },
  parties: { flexDirection: "row", marginTop: 20, gap: 24 },
  label: {
    fontSize: 10.5,
    fontWeight: 700,
    color: INK,
    letterSpacing: 0.4,
    marginBottom: 5,
  },
  customer: { fontSize: 9.5, fontWeight: 600, color: INK },
  metaRow: { flexDirection: "row", justifyContent: "flex-end", gap: 14 },
  metaLabel: { textAlign: "right" },
  metaValue: { width: 100, textAlign: "right" },
  draft: {
    marginTop: 6,
    textAlign: "right",
    fontSize: 8,
    fontWeight: 700,
    color: "#9b691d",
  },
  tableHead: {
    flexDirection: "row",
    marginTop: 18,
    paddingTop: 12,
    paddingBottom: 10,
    borderTopLeftRadius: 6,
    borderTopRightRadius: 6,
    borderBottomWidth: 1.2,
    borderBottomColor: "#fff",
    color: "#fff",
    fontSize: 8,
    fontWeight: 700,
    letterSpacing: 0.4,
  },
  row: {
    flexDirection: "row",
    paddingVertical: 9,
    color: "#fff",
    borderBottomWidth: 0.75,
  },
  no: { width: "9%", paddingLeft: 14 },
  desc: { width: "40%", paddingRight: 8 },
  price: { width: "17%", paddingHorizontal: 4 },
  qty: { width: "14%", paddingHorizontal: 4, textAlign: "center" },
  total: { width: "20%", paddingHorizontal: 4, paddingRight: 14 },
  sums: {
    paddingTop: 6,
    paddingBottom: 4,
    borderBottomLeftRadius: 6,
    borderBottomRightRadius: 6,
    color: "#fff",
  },
  sumRow: { flexDirection: "row", paddingVertical: 2.5, fontSize: 8.5 },
  sumLabel: { width: "40%", textAlign: "right", paddingRight: 14 },
  grandRow: {
    flexDirection: "row",
    marginTop: 6,
    paddingVertical: 10,
    borderTopWidth: 1.2,
    fontSize: 9.5,
    fontWeight: 700,
    letterSpacing: 0.4,
  },
  closing: { marginTop: 20 },
  sectionTitle: {
    fontSize: 10,
    fontWeight: 700,
    color: INK,
    marginBottom: 4,
  },
  bankRow: { flexDirection: "row", fontSize: 8.5 },
  bankLabel: { width: 54, fontWeight: 700, color: INK },
  end: { flexDirection: "row", alignItems: "flex-end", gap: 28 },
  signature: { alignSelf: "flex-end", width: 170, marginTop: 14 },
  sign: {
    fontFamily: "Kristi",
    fontSize: 30,
    lineHeight: 1.35,
    textAlign: "center",
    borderBottomWidth: 0.8,
    borderBottomColor: INK,
  },
  signTitle: { marginTop: 3, fontSize: 8, color: MUTED, textAlign: "center" },
});

/** The top wave, or the bottom one turned upside down. */
function Wave({
  bottom,
  main,
  second,
}: {
  bottom?: boolean;
  main: string;
  second: string;
}) {
  const path = (d: string) => (bottom ? waveFlipped(d) : d);
  return (
    <Svg
      width={WAVE_WIDTH}
      height={WAVE_HEIGHT}
      viewBox={`0 0 ${WAVE_WIDTH} ${WAVE_HEIGHT}`}
    >
      <Path d={path(WAVE.back)} fill={second} />
      <Path d={path(WAVE.front)} fill={main} />
      <Path d={path(WAVE.edge)} stroke="#fff" strokeWidth={3} fill="none" />
    </Svg>
  );
}

/** The Wave template as an A4 page set; mirrors `WavePreview`. */
export function WavePage({ doc }: { doc: BusinessDocument }) {
  registerFonts();
  const { issuer, customer } = doc.snapshot;
  const main = issuer.accent;
  const second = issuer.secondaryAccent;
  const line = tint(main, 0.62);
  const soft = tint(main, 0.3);
  const prices = doc.showItemPrices !== false;
  const desc = prices ? s.desc : { ...s.desc, width: "57%" };
  const draft = doc.status === "draft";
  const { word, issuerLines, customerLines, meta, sums, bank } =
    waveContent(doc);
  const sections = closingSections(doc);
  const signatory = issuer.signatoryName.trim();
  const signature = signatory ? (
    <View style={s.signature} wrap={false}>
      <Text style={{ ...s.sign, color: main }}>{signatory}</Text>
      {issuer.signatoryTitle.trim() && (
        <Text style={s.signTitle}>{issuer.signatoryTitle}</Text>
      )}
    </View>
  ) : null;
  // Short terms and notes share a row with the signature.
  const short = sections.reduce((n, x) => n + x.text.length, 0) <= 400;
  return (
    <Page size="A4" style={s.page} wrap>
      {/* Not fixed: the top wave is on the first page only. */}
      <View style={{ ...s.wave, top: 0 }}>
        <Wave main={main} second={second} />
      </View>
      <View fixed style={{ ...s.wave, top: PAGE_HEIGHT - WAVE_HEIGHT }}>
        <Wave bottom main={main} second={second} />
      </View>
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

      <View style={s.head}>
        <View style={s.brand}>
          {issuer.logo ? (
            <>
              <Image src={issuer.logo} style={s.logo} />
              <Text style={s.brandName}>{issuer.name}</Text>
            </>
          ) : (
            <Text style={{ ...s.brandNameLarge, color: main }}>
              {issuer.name}
            </Text>
          )}
          {issuerLines.map((text) => (
            <Text key={text} style={s.brandLine}>
              {text}
            </Text>
          ))}
        </View>
        <Text
          style={{ ...s.title, fontSize: doc.kind === "invoice" ? 40 : 31 }}
        >
          {word.toUpperCase()}
        </Text>
      </View>

      <View style={s.parties}>
        <View style={{ flex: 1 }}>
          <Text style={s.label}>ISSUED TO:</Text>
          <Text style={s.customer}>{customer.name}</Text>
          {customerLines.map((text) => (
            <Text key={text}>{text}</Text>
          ))}
        </View>
        <View style={{ width: "46%" }}>
          {meta.map(([label, value], i) => (
            <View
              key={label}
              style={{
                ...s.metaRow,
                ...(i === 0
                  ? {
                      fontSize: 10.5,
                      fontWeight: 700,
                      color: INK,
                      marginBottom: 4,
                    }
                  : {}),
              }}
            >
              <Text style={s.metaLabel}>{label}</Text>
              <Text style={s.metaValue}>{value}</Text>
            </View>
          ))}
          {draft && <Text style={s.draft}>DRAFT · NOT ISSUED</Text>}
        </View>
      </View>

      <View>
        {/* `fixed` repeats the heading on each page the table continues onto. */}
        <View style={{ ...s.tableHead, backgroundColor: main }} fixed>
          <Text style={s.no}>NO.</Text>
          <Text style={desc}>ITEM DESCRIPTION</Text>
          {prices && <Text style={s.price}>PRICE</Text>}
          <Text style={s.qty}>QTY</Text>
          <Text style={s.total}>SUBTOTAL</Text>
        </View>
        {doc.lines.flatMap((item, number) => {
          const amounts = modernAmounts(item, prices);
          return splitDescription(item.description).map((description, part) => (
            <View
              key={`${item.id}-${part}`}
              style={{
                ...s.row,
                backgroundColor: main,
                borderBottomColor: line,
              }}
              wrap={false}
            >
              <Text style={s.no}>{part ? "" : waveNumber(number)}</Text>
              <View style={desc}>
                <Text>{part ? `${item.name} (continued)` : item.name}</Text>
                {description && (
                  <Text style={{ fontSize: 8, color: soft }}>
                    {description}
                  </Text>
                )}
              </View>
              {prices && (
                <Text style={s.price}>{part ? "" : amounts.price}</Text>
              )}
              <Text style={s.qty}>
                {part
                  ? ""
                  : `${item.quantity}${item.unit && item.unit !== "Item" ? ` ${item.unit}` : ""}`}
              </Text>
              <Text style={s.total}>{part ? "" : amounts.total}</Text>
            </View>
          ));
        })}
      </View>
      <View style={{ ...s.sums, backgroundColor: main }} wrap={false}>
        {sums.map((row) =>
          row.total ? (
            <View
              key={row.label}
              style={{ ...s.grandRow, borderTopColor: "#fff" }}
            >
              <View style={{ flexGrow: 1 }} />
              <Text style={s.sumLabel}>{row.label}</Text>
              <Text style={s.total}>{row.value}</Text>
            </View>
          ) : (
            <View key={row.label} style={s.sumRow}>
              <View style={{ flexGrow: 1 }} />
              <Text style={s.sumLabel}>{row.label}</Text>
              <Text style={s.total}>{row.value}</Text>
            </View>
          ),
        )}
      </View>

      {bank.length > 0 && (
        <View style={s.closing} wrap={false}>
          <Text style={s.sectionTitle}>Payment Information</Text>
          {bank.map(([label, value]) => (
            <View key={label} style={s.bankRow}>
              <Text style={s.bankLabel}>{label}</Text>
              <Text style={{ width: 10 }}>:</Text>
              <Text style={{ flex: 1 }}>{value}</Text>
            </View>
          ))}
        </View>
      )}
      {/* The signature, on its line, ends the document: beside the terms
          and notes, or under them when they're long. */}
      <View style={s.end} wrap={!short}>
        <View style={{ flex: 1 }}>
          {sections.map((section) => (
            <View key={section.id} style={{ marginTop: 12 }}>
              {/* Keeps the heading with at least a line of its text. */}
              <Text style={s.sectionTitle} minPresenceAhead={24}>
                {section.title}
              </Text>
              <Text style={{ fontSize: 8.5, color: MUTED }}>
                {section.text}
              </Text>
            </View>
          ))}
        </View>
        {short && signature}
      </View>
      {!short && signature}
    </Page>
  );
}
