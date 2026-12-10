"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  FileText,
  Plus,
  ChevronRight,
  Building2,
  ListFilter,
  Trash2,
} from "lucide-react";
import { useData } from "@/components/provider";
import {
  BusinessMark,
  Button,
  Empty,
  Field,
  Modal,
  SearchBox,
} from "@/components/ui";
import { Select } from "@/components/select";
import {
  invoiceStatus,
  shownNumber,
  type InvoiceStatus,
} from "@/domain/receivables";
import { StatusBadge } from "./payments";
import { money, dateLabel } from "@/domain/documents";
import type { BusinessDocument } from "@/domain/types";
export function CreateDocument({
  businessId,
  label = "Create document",
}: {
  businessId?: string;
  label?: string;
}) {
  const { db } = useData();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState(businessId || "");
  const [kind, setKind] = useState<BusinessDocument["kind"]>("invoice");
  return (
    <>
      <Button onClick={() => setOpen(true)}>
        <Plus size={17} />
        {label}
      </Button>
      <Modal
        open={open}
        onOpenChange={setOpen}
        title="Let’s create a document"
        description="Choose the issuing business and the document you need."
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setOpen(false);
            router.push(`/businesses/${selected}/documents/new?kind=${kind}`);
          }}
        >
          <Field label="Document type">
            <Select
              value={kind}
              onChange={(v) => setKind(v as BusinessDocument["kind"])}
              options={[
                { value: "invoice", label: "Invoice" },
                { value: "quotation", label: "Quotation" },
              ]}
            />
          </Field>
          <Field label="Issuing client business">
            <Select
              required
              searchable
              placeholder="Choose a business"
              value={selected}
              onChange={setSelected}
              options={(db?.businesses ?? [])
                .filter((b) => !b.archived || b.id === selected)
                .map((b) => ({ value: b.id, label: b.name }))}
            />
          </Field>
          <div className="info-note">
            <Building2 size={19} />
            <span>
              The document will use this business’s branding and banking
              details.
            </span>
          </div>
          <div className="dialog-actions">
            <Button
              variant="secondary"
              type="button"
              onClick={() => setOpen(false)}
            >
              Cancel
            </Button>
            <Button type="submit">
              Continue
              <ArrowRight size={17} />
            </Button>
          </div>
        </form>
      </Modal>
    </>
  );
}
/** "Issued" means issued but not yet sent to the client. */
function matchesStatus(actual: InvoiceStatus, wanted: string) {
  return !wanted || actual === wanted;
}
export function DocumentList({ businessId }: { businessId?: string }) {
  const { db, employee } = useData();
  const admin = employee?.role === "admin";
  const [remove, setRemove] = useState<BusinessDocument | null>(null);
  const [kind, setKind] = useState<BusinessDocument["kind"]>("invoice");
  const [query, setQuery] = useState("");
  const [business, setBusiness] = useState("");
  const [status, setStatus] = useState("");
  if (!db) return null;
  const anySuper = db.businesses.some((b) => b.isSuper);
  const statusOptions = [
    { value: "", label: "All statuses" },
    { value: "draft", label: "Draft" },
    { value: "issued", label: "Issued (not sent)" },
    ...(kind === "quotation" && anySuper
      ? [{ value: "emailed", label: "Emailed" }]
      : []),
    ...(kind === "invoice" && anySuper
      ? [
          { value: "unpaid", label: "Unpaid" },
          { value: "partial", label: "Partially paid" },
          { value: "overdue", label: "Overdue" },
          { value: "paid", label: "Paid" },
          { value: "cancelled", label: "Cancelled" },
        ]
      : []),
    { value: "superseded", label: "Superseded" },
  ];
  const docs = db.documents
    .filter(
      (d) =>
        d.kind === kind &&
        (!businessId || d.businessId === businessId) &&
        (!business || d.businessId === business) &&
        matchesStatus(invoiceStatus(db, d), status) &&
        `${d.number} ${shownNumber(db, d)} ${d.snapshot.issuer.name} ${d.snapshot.customer.name}`
          .toLowerCase()
          .includes(query.toLowerCase()),
    )
    // Latest document date first; on the same date, the higher number.
    .sort(
      (a, b) =>
        b.date.localeCompare(a.date) ||
        b.number.localeCompare(a.number, "en", { numeric: true }) ||
        b.updatedAt.localeCompare(a.updatedAt),
    );
  const total = db.documents.filter(
    (d) => d.kind === kind && (!businessId || d.businessId === businessId),
  ).length;
  return (
    <section className="card document-list">
      <div className="list-heading">
        <div>
          <h2>{businessId ? "Business documents" : "All documents"}</h2>
          <p>
            {businessId
              ? "Every quotation and invoice, in one place."
              : "A clear view of the work across your client businesses."}
          </p>
        </div>
        <span className="subtle-label">
          {total} {kind}s
        </span>
      </div>
      <div className="tabs" role="tablist" aria-label="Document type">
        <button
          role="tab"
          aria-selected={kind === "invoice"}
          className={kind === "invoice" ? "selected" : ""}
          onClick={() => setKind("invoice")}
        >
          <FileText size={16} />
          Invoices
          <span>
            {
              db.documents.filter(
                (d) =>
                  d.kind === "invoice" &&
                  (!businessId || d.businessId === businessId),
              ).length
            }
          </span>
        </button>
        <button
          role="tab"
          aria-selected={kind === "quotation"}
          className={kind === "quotation" ? "selected" : ""}
          onClick={() => setKind("quotation")}
        >
          <FileText size={16} />
          Quotations
          <span>
            {
              db.documents.filter(
                (d) =>
                  d.kind === "quotation" &&
                  (!businessId || d.businessId === businessId),
              ).length
            }
          </span>
        </button>
      </div>
      <div className="filters">
        <SearchBox
          value={query}
          onChange={setQuery}
          placeholder="Search document, business or customer…"
        />
        {!businessId && (
          <Select
            aria-label="Filter by client business"
            value={business}
            onChange={setBusiness}
            leadingIcon={<Building2 size={17} />}
            options={[
              { value: "", label: "All client businesses" },
              ...db.businesses.map((b) => ({ value: b.id, label: b.name })),
            ]}
          />
        )}
        <Select
          aria-label="Filter by status"
          value={status}
          onChange={setStatus}
          leadingIcon={<ListFilter size={17} />}
          menuLabel="Filter by status"
          searchable={false}
          options={statusOptions}
        />
      </div>
      {docs.length ? (
        <div className="table-scroll">
          <table className="doc-table">
            <thead>
              <tr>
                <th>Document</th>
                <th>
                  {businessId ? "Customer" : "Client business / Customer"}
                </th>
                <th>Date</th>
                <th className="numeric">Amount</th>
                <th>Status</th>
                <th>
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {docs.map((doc) => (
                <tr key={doc.id}>
                  <td className="cell-doc">
                    <Link className="doc-number" href={`/documents/${doc.id}`}>
                      <span className={`doc-icon ${doc.kind}`}>
                        <FileText size={17} />
                      </span>
                      <span>
                        {shownNumber(db, doc) || "Unnumbered draft"}
                        <small>
                          {doc.kind === "invoice" ? "Invoice" : "Quotation"}
                        </small>
                      </span>
                    </Link>
                  </td>
                  <td className="cell-party">
                    <div className="table-business">
                      {!businessId && (
                        <BusinessMark business={doc.snapshot.issuer} small />
                      )}
                      <div>
                        <strong>
                          {businessId
                            ? doc.snapshot.customer.name
                            : doc.snapshot.issuer.name}
                        </strong>
                        <small>
                          {businessId
                            ? doc.snapshot.customer.email
                            : doc.snapshot.customer.name}
                        </small>
                      </div>
                    </div>
                  </td>
                  <td className="muted nowrap cell-date">
                    {dateLabel(doc.date)}
                  </td>
                  <td className="numeric amount cell-amount">
                    {money(doc.totals.total)}
                  </td>
                  <td className="cell-status">
                    <StatusBadge db={db} doc={doc} />
                  </td>
                  <td className="cell-actions">
                    <Link
                      className="icon-btn"
                      href={`/documents/${doc.id}`}
                      aria-label={`Open ${shownNumber(db, doc) || "Unnumbered draft"}`}
                    >
                      <ChevronRight size={18} />
                    </Link>
                    {admin && (
                      <button
                        className="icon-btn"
                        aria-label={`Delete ${shownNumber(db, doc) || "Unnumbered draft"}`}
                        onClick={() => setRemove(doc)}
                      >
                        <Trash2 size={17} />
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <Empty
          title={`No ${kind}s found`}
          description="Try another search or filter, or start a new document."
        >
          <Button
            variant="secondary"
            onClick={() => {
              setQuery("");
              setBusiness("");
              setStatus("");
            }}
          >
            Clear filters
          </Button>
        </Empty>
      )}
      <DeleteDocument doc={remove} onClose={() => setRemove(null)} />
      <div className="table-footer">
        <span>
          Showing {docs.length} {kind}
          {docs.length !== 1 ? "s" : ""}
        </span>
        <span>All amounts in ZAR</span>
      </div>
    </section>
  );
}

/** Admin only: confirms and permanently deletes an invoice or quotation. */
export function DeleteDocument({
  doc,
  onClose,
  onDeleted,
}: {
  doc: BusinessDocument | null;
  onClose: () => void;
  onDeleted?: () => void;
}) {
  const { db, deleteDocument } = useData();
  const [deleting, setDeleting] = useState(false);
  const [typed, setTyped] = useState("");
  const shown = doc && db ? shownNumber(db, doc) : "";
  // Drafts have no number yet, so they ask for DELETE instead.
  const answer = shown || "DELETE";
  const same = (a: string, b: string) =>
    a.trim().toLowerCase() === b.trim().toLowerCase();
  // The listed number, or the original one of an edited version (INV-0002-1).
  const matches =
    !!doc && (same(typed, answer) || (!!doc.number && same(typed, doc.number)));
  const close = () => {
    setTyped("");
    onClose();
  };
  return (
    <Modal
      open={!!doc}
      onOpenChange={close}
      title={`Delete ${doc?.kind ?? "document"}?`}
      description="This can’t be undone."
    >
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (!doc || !matches) return;
          setDeleting(true);
          const deleted = await deleteDocument(
            doc.id,
            `${doc.kind === "invoice" ? "Invoice" : "Quotation"} deleted.`,
          );
          setDeleting(false);
          if (!deleted) return;
          close();
          onDeleted?.();
        }}
      >
        <p>
          <strong>{shown || "This unnumbered draft"}</strong> for{" "}
          {doc?.snapshot.customer.name} will be permanently deleted
          {doc?.kind === "invoice"
            ? ", with its payments, emails and reminders."
            : "."}
        </p>
        <Field
          label={
            shown
              ? `Type the ${doc?.kind} number “${shown}” to confirm`
              : "Type “DELETE” to confirm"
          }
        >
          <input
            value={typed}
            autoComplete="off"
            spellCheck={false}
            onChange={(e) => setTyped(e.target.value)}
          />
        </Field>
        <div className="dialog-actions">
          <Button variant="secondary" type="button" onClick={close}>
            Cancel
          </Button>
          <Button
            variant="danger"
            type="submit"
            disabled={!matches || deleting}
          >
            <Trash2 size={16} />
            {deleting ? "Deleting…" : `Delete ${doc?.kind ?? "document"}`}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
