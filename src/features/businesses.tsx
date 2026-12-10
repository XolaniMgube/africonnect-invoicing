"use client";
import { useEffect, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import {
  Plus,
  ArrowUpRight,
  Building2,
  Users,
  Package,
  Settings2,
  Archive,
  RotateCcw,
  Upload,
  Mail,
  ArrowLeft,
  ListFilter,
  LayoutGrid,
  CircleCheck,
  ArrowRight,
  Check,
  Trash2,
} from "lucide-react";
import {
  FormSection,
  StepNav,
  reportInvalid,
  type Step,
} from "@/components/form-layout";
import { Select } from "@/components/select";
import { useData } from "@/components/provider";
import {
  Button,
  BusinessMark,
  Empty,
  Field,
  Modal,
  ModalClose,
  PageHeading,
  SearchBox,
  Badge,
} from "@/components/ui";
import {
  useUnsavedChanges,
  hasVisibleUnsavedChanges,
} from "@/components/unsaved";
import { LOGO_MAX_BYTES } from "@/data/errors";
import { parseRecipients } from "../../supabase/functions/_shared/invoice-email";
import { validateBusiness } from "@/domain/businesses";
import type { Business } from "@/domain/types";
import { DESIGN_DEFAULTS } from "@/domain/templates";
import { TemplateFields } from "./template-picker";
import { MailSettingsCard } from "./mail-settings";
import { CreateDocument, DocumentList } from "./document-list";
export const newBusiness = (): Business => ({
  id: crypto.randomUUID(),
  name: "",
  industry: "",
  logo: "",
  accent: "#286044",
  ...DESIGN_DEFAULTS,
  email: "",
  phone: "",
  address: "",
  registration: "",
  vat: "",
  bank: "",
  accountName: "",
  accountNumber: "",
  branch: "",
  archived: false,
  isSuper: false,
  emailFrom: "",
  defaultCc: [],
  taxRate: 0,
  invoicePrefix: "INV",
  quotationPrefix: "QUO",
  paymentDays: 30,
  validityDays: 14,
  paymentTerms: "",
  quotationTerms: "",
  notes: "",
});
/** "Add business" button and dialog; after saving, opens the new workspace. */
export function AddBusiness({
  variant = "primary",
}: {
  variant?: "primary" | "secondary";
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant={variant} onClick={() => setOpen(true)}>
        <Plus size={17} />
        Add business
      </Button>
      <Modal
        open={open}
        onOpenChange={(v) => {
          if (
            !v &&
            hasVisibleUnsavedChanges() &&
            !confirm("Discard unsaved business details?")
          )
            return;
          setOpen(v);
        }}
        title="Add a client business"
        description="Set up the business that will appear as the issuer on its documents."
        wide
        flush
      >
        <BusinessForm
          onSaved={(saved) => {
            setOpen(false);
            router.push(`/businesses/${saved.id}`);
          }}
        />
      </Modal>
    </>
  );
}
export function Businesses() {
  const { db, employee, setBusinessArchived } = useData();
  const admin = employee?.role === "admin";
  const [archiving, setArchiving] = useState(false);
  const [remove, setRemove] = useState<Business | null>(null);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("active");
  const [archive, setArchive] = useState<Business | null>(null);
  if (!db) return null;
  const records = db.businesses.filter(
    (b) =>
      (filter === "all" ||
        (filter === "archived" ? b.archived : !b.archived)) &&
      `${b.name} ${b.industry}`.toLowerCase().includes(query.toLowerCase()),
  );
  return (
    <>
      <PageHeading eyebrow="BUSINESSES YOU SUPPORT" title="Client businesses">
        <AddBusiness />
      </PageHeading>
      <div className="filters standalone">
        <SearchBox
          value={query}
          onChange={setQuery}
          placeholder="Search business name or industry…"
        />
        <Select
          aria-label="Business status"
          value={filter}
          onChange={setFilter}
          leadingIcon={<ListFilter size={17} />}
          menuLabel="Filter by status"
          options={[
            {
              value: "all",
              label: "All businesses",
              icon: <LayoutGrid size={17} />,
            },
            {
              value: "active",
              label: "Active businesses",
              icon: <CircleCheck size={17} />,
            },
            {
              value: "archived",
              label: "Archived businesses",
              icon: <Archive size={17} />,
            },
          ]}
        />
        <span className="muted">{records.length} businesses</span>
      </div>
      <div className="business-grid">
        {records.map((b) => (
          <article className="card business-card" key={b.id}>
            <div className="flex justify-between items-center">
              <BusinessMark business={b} />
              <span className="badge-group">
                {b.isSuper && <Badge status="super" />}
                <Badge status={b.archived ? "archived" : "active"} />
              </span>
            </div>
            <h2>{b.name}</h2>
            <p>{b.industry || "Client business"}</p>
            <div className="business-contact">
              <Mail size={15} />
              {b.email || "No email added"}
            </div>
            <div className="business-card-stats">
              <div>
                <strong>
                  {db.customers.filter((c) => c.businessId === b.id).length}
                </strong>
                <span>Customers</span>
              </div>
              <div>
                <strong>
                  {db.documents.filter((d) => d.businessId === b.id).length}
                </strong>
                <span>Documents</span>
              </div>
              <div>
                <strong>{b.taxRate ? `${b.taxRate}%` : "No VAT"}</strong>
                <span>Default tax</span>
              </div>
            </div>
            <div className="business-card-actions">
              <Link className="btn secondary" href={`/businesses/${b.id}`}>
                Open workspace
                <ArrowUpRight size={16} />
              </Link>
              <Link
                className="icon-btn"
                href={`/businesses/${b.id}/settings`}
                aria-label={`Edit ${b.name}`}
              >
                <Settings2 size={18} />
              </Link>
              <button
                className="icon-btn"
                aria-label={`${b.archived ? "Restore" : "Archive"} ${b.name}`}
                onClick={() => setArchive(b)}
              >
                {b.archived ? <RotateCcw size={18} /> : <Archive size={18} />}
              </button>
              {admin && (
                <button
                  className="icon-btn"
                  aria-label={`Delete ${b.name}`}
                  onClick={() => setRemove(b)}
                >
                  <Trash2 size={18} />
                </button>
              )}
            </div>
          </article>
        ))}
      </div>
      {!records.length && (
        <Empty
          title="No businesses found"
          description="Try another search or add your first client business."
        >
          <AddBusiness variant="secondary" />
        </Empty>
      )}
      <Modal
        open={!!archive}
        onOpenChange={() => setArchive(null)}
        title={`${archive?.archived ? "Restore" : "Archive"} business?`}
        description={
          archive?.archived
            ? "This business will be available for creating documents again."
            : "Historical documents are preserved. New documents and edits will be paused until the business is restored."
        }
      >
        <p>{archive?.name}</p>
        <div className="dialog-actions">
          <Button variant="secondary" onClick={() => setArchive(null)}>
            Cancel
          </Button>
          <Button
            disabled={archiving}
            onClick={async () => {
              if (!archive) return;
              setArchiving(true);
              const saved = await setBusinessArchived(
                archive.id,
                !archive.archived,
                archive.archived ? "Business restored." : "Business archived.",
              );
              setArchiving(false);
              if (saved) setArchive(null);
            }}
          >
            {archive?.archived ? "Restore business" : "Archive business"}
          </Button>
        </div>
      </Modal>
      <DeleteBusiness business={remove} onClose={() => setRemove(null)} />
    </>
  );
}
/** Admin only. Typing the name guards against deleting the wrong business. */
function DeleteBusiness({
  business,
  onClose,
}: {
  business: Business | null;
  onClose: () => void;
}) {
  const { db, deleteBusiness } = useData();
  const [typed, setTyped] = useState("");
  const [deleting, setDeleting] = useState(false);
  const count = (rows: { businessId: string }[] = []) =>
    rows.filter((r) => r.businessId === business?.id).length;
  const docs = count(db?.documents);
  const customers = count(db?.customers);
  const items = count(db?.items);
  const plural = (n: number, word: string) =>
    `${n} ${word}${n === 1 ? "" : "s"}`;
  const matches = !!business && typed.trim() === business.name.trim();
  return (
    <Modal
      open={!!business}
      onOpenChange={() => {
        setTyped("");
        onClose();
      }}
      title="Delete business?"
      description="This can’t be undone. Archive the business instead to keep its records."
    >
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (!business || !matches) return;
          setDeleting(true);
          const deleted = await deleteBusiness(
            business.id,
            "Business deleted.",
          );
          setDeleting(false);
          if (deleted) {
            setTyped("");
            onClose();
          }
        }}
      >
        <p>
          <strong>{business?.name}</strong> and its {plural(docs, "document")},{" "}
          {plural(customers, "customer")} and {plural(items, "item")} will be
          permanently deleted, with their payments, emails and reminders.
        </p>
        <Field label={`Type “${business?.name ?? ""}” to confirm`}>
          <input
            value={typed}
            autoComplete="off"
            onChange={(e) => setTyped(e.target.value)}
          />
        </Field>
        <div className="dialog-actions">
          <ModalClose>
            <Button variant="secondary" type="button">
              Cancel
            </Button>
          </ModalClose>
          <Button
            variant="danger"
            type="submit"
            disabled={!matches || deleting}
          >
            <Trash2 size={16} />
            {deleting ? "Deleting…" : "Delete business"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
const STEPS: Step[] = [
  { title: "Business identity", description: "Company and contact details" },
  { title: "Banking details", description: "Where clients pay" },
  { title: "Document preferences", description: "Numbering, VAT and terms" },
  { title: "Document design", description: "Template and colours" },
];
const STEP_INTROS = [
  "This identity appears on the business’s invoices and quotations.",
  "Use the client business’s details, not Africonnect’s.",
  "Defaults for new invoices and quotations; each document can change them.",
  "How this business’s invoices and quotations look. Issued documents keep the design they were issued with.",
];
/** Which step of the form a validation message belongs to. */
function stepOf(problem: string): number {
  if (/company name|contact email|business address/i.test(problem)) return 0;
  if (/template|colour|closing message|signatory/i.test(problem)) return 3;
  return 2;
}
/**
 * The business profile. Adding a business is a four-step form in a dialog;
 * editing one (Business settings) shows the same sections on one page.
 */
export function BusinessForm({
  initial,
  onSaved,
}: {
  initial?: Business;
  onSaved?: (business: Business) => void;
}) {
  const { db, saveBusiness, uploadLogo, notify, backend } = useData();
  const wizard = !initial;
  // Supabase keeps a file per upload. The browser-only demo stores the image
  // itself in local storage (about 5 MB in total) and copies it into every
  // issued snapshot, so it stays small there.
  const logoLimit =
    backend === "supabase"
      ? { bytes: LOGO_MAX_BYTES, label: "3 MB" }
      : { bytes: 300 * 1024, label: "300 KB" };
  const [form, setForm] = useState<Business>(() =>
    initial ? structuredClone(initial) : newBusiness(),
  );
  const [baseline, setBaseline] = useState(() => JSON.stringify(form));
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const [step, setStep] = useState(0);
  const [reached, setReached] = useState(0);
  const content = useRef<HTMLDivElement>(null);
  // Edit page: the section in view, kept in step with the side navigation.
  const sections = useRef<(HTMLElement | null)[]>([]);
  const jumping = useRef(false);
  const release = useRef(0);
  useEffect(() => {
    if (wizard) return;
    const follow = () => {
      // While a clicked section scrolls into place, keep it selected.
      if (jumping.current) {
        window.clearTimeout(release.current);
        release.current = window.setTimeout(() => {
          jumping.current = false;
          follow();
        }, 150);
        return;
      }
      const els = sections.current.filter((el) => el !== null);
      if (!els.length) return;
      const line = Math.min(window.innerHeight * 0.3, 160);
      let current = 0;
      els.forEach((el, i) => {
        if (el.getBoundingClientRect().top <= line) current = i;
      });
      // The last section may be too short to reach the line.
      if (
        els[els.length - 1].getBoundingClientRect().bottom <= window.innerHeight
      )
        current = els.length - 1;
      setStep(current);
    };
    window.addEventListener("scroll", follow, { capture: true, passive: true });
    window.addEventListener("resize", follow);
    return () => {
      window.removeEventListener("scroll", follow, { capture: true });
      window.removeEventListener("resize", follow);
      window.clearTimeout(release.current);
    };
  }, [wizard]);
  function jumpTo(index: number) {
    const el = sections.current[index];
    if (!el) return;
    setStep(index);
    jumping.current = true;
    window.clearTimeout(release.current);
    release.current = window.setTimeout(() => {
      jumping.current = false;
    }, 600);
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollIntoView({ behavior: still ? "auto" : "smooth", block: "start" });
    el.querySelector<HTMLElement>("h2")?.focus({ preventScroll: true });
  }
  const dirty = JSON.stringify(form) !== baseline;
  useUnsavedChanges(dirty);
  const update = (key: keyof Business, value: string | number) =>
    setForm((f) => ({ ...f, [key]: value }));
  const text = (
    key: keyof Business,
    label: string,
    size: "sm" | "md" | "lg" | "full",
    {
      required = false,
      type = "text",
      placeholder,
    }: { required?: boolean; type?: string; placeholder?: string } = {},
  ) => (
    <Field label={label} size={size}>
      <input
        type={type}
        required={required}
        placeholder={placeholder}
        value={String(form[key])}
        onChange={(e) => update(key, e.target.value)}
      />
    </Field>
  );
  async function upload(file?: File) {
    if (!file) return;
    if (
      !["image/png", "image/jpeg"].includes(file.type) ||
      file.size > logoLimit.bytes
    ) {
      notify(
        `Choose a PNG or JPEG logo smaller than ${logoLimit.label}.`,
        true,
      );
      return;
    }
    setBusy(true);
    try {
      const bitmap = await createImageBitmap(file);
      if (bitmap.width > 2000 || bitmap.height > 2000) {
        bitmap.close();
        throw new Error(
          "Logo dimensions must be no more than 2,000 × 2,000 pixels.",
        );
      }
      bitmap.close();
      const url = await uploadLogo(form.id, file);
      if (url) update("logo", url);
    } catch (e) {
      notify((e as Error).message || "Unable to read this image.", true);
    } finally {
      setBusy(false);
    }
  }
  /** The business as it will be saved: trimmed name, cleaned CC list. */
  function cleaned(): Business {
    // The two Default CC boxes may hold blanks while editing.
    return {
      ...form,
      name: form.name.trim(),
      defaultCc: parseRecipients(form.defaultCc.join(",")),
    };
  }
  function goTo(next: number) {
    setErrors([]);
    setStep(next);
    setReached((r) => Math.max(r, next));
    content.current?.scrollTo({ top: 0 });
  }
  /** Checks the current step, then moves on. */
  function next() {
    if (reportInvalid(content.current)) return;
    const problems = validateBusiness(cleaned()).filter(
      (p) => stepOf(p) === step,
    );
    setErrors(problems);
    if (!problems.length) goTo(step + 1);
  }
  async function save() {
    if (saving) return;
    const business = cleaned();
    const problems = validateBusiness(business);
    setErrors(problems);
    if (problems.length) {
      if (wizard) setStep(Math.min(...problems.map(stepOf)));
      return;
    }
    setSaving(true);
    const saved = await saveBusiness(
      {
        ...business,
        // Archive status is managed from the business list, never by this form.
        archived:
          db?.businesses.find((b) => b.id === form.id)?.archived ?? false,
        // Likewise super-business status, which only Admins change
        // (on the Users & access page).
        isSuper: db?.businesses.find((b) => b.id === form.id)?.isSuper ?? false,
      },
      initial ? "Business profile saved." : "Client business added.",
    );
    setSaving(false);
    if (saved) {
      setBaseline(JSON.stringify(form));
      onSaved?.(saved);
    }
  }

  const identity = (
    <>
      <div className="logo-upload">
        <BusinessMark business={form} />
        <div>
          <strong>Business logo</strong>
          <small>PNG or JPEG · up to {logoLimit.label} · 2,000 px max</small>
        </div>
        <div className="logo-actions">
          {form.logo && (
            <Button
              type="button"
              variant="ghost"
              onClick={() => update("logo", "")}
            >
              Remove
            </Button>
          )}
          <label className="btn secondary">
            <Upload size={16} />
            {busy
              ? backend === "supabase"
                ? "Uploading…"
                : "Reading image…"
              : "Upload logo"}
            <input
              className="sr-only"
              type="file"
              accept="image/png,image/jpeg"
              aria-label="Upload business logo"
              disabled={busy}
              onChange={(e) => void upload(e.target.files?.[0])}
            />
          </label>
        </div>
      </div>
      <FormSection title="Company">
        <div className="form-cols">
          {text("name", "Trading / company name", "lg", {
            required: true,
            placeholder: "e.g. Glen Zamba Construction",
          })}
          {text("industry", "Industry", "sm", {
            placeholder: "e.g. Construction",
          })}
          {text("registration", "Business Registration Number", "md", {
            placeholder: "e.g. 2026/123456/07",
          })}
          {text("vat", "VAT registration number", "md", {
            placeholder: "e.g. 4123456789",
          })}
        </div>
      </FormSection>
      <FormSection title="Contact">
        <div className="form-cols">
          {text("email", "Contact email", "md", {
            type: "email",
            placeholder: "info@company.co.za",
          })}
          {text("phone", "Phone", "md", { placeholder: "+27 00 000 0000" })}
          {text("website", "Website", "md", {
            placeholder: "www.company.co.za",
          })}
          <Field label="Business address" size="full">
            <textarea
              rows={3}
              placeholder="Street, suburb, city and postal code"
              value={form.address}
              onChange={(e) => update("address", e.target.value)}
            />
          </Field>
        </div>
      </FormSection>
    </>
  );
  const banking = (
    <FormSection>
      <div className="form-cols">
        {text("bank", "Bank name", "md", { placeholder: "e.g. FNB" })}
        {text("accountName", "Account holder", "md")}
        {text("accountNumber", "Account number", "md")}
        {text("branch", "Branch code", "sm")}
      </div>
    </FormSection>
  );
  const preferences = (
    <>
      <FormSection
        title="Numbering"
        description="Leave a prefix empty if this business numbers its documents without one (0001 instead of INV-0001). Each new document continues from the highest issued number used so far. Drafts do not reserve numbers."
      >
        <div className="form-cols">
          {text("invoicePrefix", "Invoice prefix", "sm")}
          {text("quotationPrefix", "Quotation prefix", "sm")}
        </div>
      </FormSection>
      <FormSection title="Payment and VAT">
        <div className="form-cols">
          <Field label="Quotation validity (days)" size="sm">
            <input
              type="number"
              required
              min="0"
              max="365"
              value={form.validityDays}
              onChange={(e) => update("validityDays", Number(e.target.value))}
            />
          </Field>
          <Field
            label="Payment period (days)"
            size="sm"
            hint="Sets each new invoice’s due date (printed on the invoice, and changeable on it)."
          >
            <input
              type="number"
              required
              min="0"
              max="365"
              value={form.paymentDays}
              onChange={(e) => update("paymentDays", Number(e.target.value))}
            />
          </Field>
          <Field
            label="Default VAT rate (%)"
            size="sm"
            hint="Set to 0 for a business that does not charge VAT."
          >
            <input
              type="number"
              required
              min="0"
              max="100"
              step="0.01"
              value={form.taxRate}
              onChange={(e) => update("taxRate", Number(e.target.value))}
            />
          </Field>
        </div>
      </FormSection>
      {form.isSuper && (
        <FormSection title="Emailing">
          <div className="form-cols">
            <Field
              label="Send invoices from"
              size="lg"
              hint="The mailbox invoices are sent from, e.g. info@africonnectsolutions.co.za. Use the same mailbox under Email sending below. Replies go to the contact email, or to this mailbox if there isn’t one."
            >
              <input
                type="email"
                value={form.emailFrom}
                onChange={(e) => update("emailFrom", e.target.value.trim())}
              />
            </Field>
            {[0, 1].map((slot) => (
              <Field
                key={slot}
                size="md"
                label={`Default CC ${slot + 1} (optional)`}
                hint={
                  slot === 0
                    ? "Copied on every emailed invoice and reminder. It can be removed when sending."
                    : undefined
                }
              >
                <input
                  type="email"
                  value={form.defaultCc[slot] ?? ""}
                  onChange={(e) =>
                    setForm((f) => {
                      const cc = [f.defaultCc[0] ?? "", f.defaultCc[1] ?? ""];
                      cc[slot] = e.target.value.trim();
                      // Trailing blanks dropped, so clearing a box isn't a change.
                      while (cc.length && !cc[cc.length - 1]) cc.pop();
                      return { ...f, defaultCc: cc };
                    })
                  }
                />
              </Field>
            ))}
          </div>
        </FormSection>
      )}
      <FormSection title="Default terms and notes">
        <div className="form-cols">
          <Field
            label="Default payment terms"
            size="md"
            hint="Pre-filled on new invoices, e.g. “Payment within 30 days.” Leave empty for none."
          >
            <textarea
              rows={3}
              maxLength={1000}
              value={form.paymentTerms}
              onChange={(e) => update("paymentTerms", e.target.value)}
            />
          </Field>
          <Field
            label="Default quotation terms"
            size="md"
            hint="Pre-filled on new quotations, e.g. “Quotation valid for 14 days.” Leave empty for none."
          >
            <textarea
              rows={3}
              maxLength={1000}
              value={form.quotationTerms}
              onChange={(e) => update("quotationTerms", e.target.value)}
            />
          </Field>
          <Field
            label="Default document notes"
            size="full"
            hint="Pre-filled on new invoices and quotations. Leave empty for none."
          >
            <textarea
              rows={3}
              value={form.notes}
              onChange={(e) => update("notes", e.target.value)}
            />
          </Field>
        </div>
      </FormSection>
    </>
  );
  const design = <TemplateFields form={form} update={update} />;
  const parts = [identity, banking, preferences, design];
  const problems = errors.length > 0 && (
    <div className="form-error" role="alert">
      <strong>Please check these details</strong>
      <ul>
        {errors.map((error) => (
          <li key={error}>{error}</li>
        ))}
      </ul>
    </div>
  );

  if (wizard) {
    const last = step === STEPS.length - 1;
    return (
      <form
        className="wizard"
        data-unsaved={dirty}
        onSubmit={(e) => {
          e.preventDefault();
          // Enter in a field moves on, like Continue; only the last step saves.
          if (last) void save();
          else next();
        }}
      >
        <StepNav
          steps={STEPS}
          current={step}
          reached={reached}
          done={(i) => i < reached}
          onSelect={goTo}
        />
        <div className="wizard-content" ref={content}>
          <header className="wizard-head">
            <h3>{STEPS[step].title}</h3>
            <p>{STEP_INTROS[step]}</p>
          </header>
          {parts[step]}
          {problems}
        </div>
        <div className="wizard-footer">
          {step === 0 ? (
            <ModalClose>
              <Button type="button" variant="secondary">
                Cancel
              </Button>
            </ModalClose>
          ) : (
            <Button
              type="button"
              variant="secondary"
              onClick={() => goTo(step - 1)}
            >
              <ArrowLeft size={16} />
              Back
            </Button>
          )}
          {last ? (
            <Button type="submit" disabled={busy || saving}>
              <Check size={16} />
              {saving ? "Saving…" : "Save business"}
            </Button>
          ) : (
            <Button type="submit" disabled={busy}>
              Continue
              <ArrowRight size={16} />
            </Button>
          )}
        </div>
      </form>
    );
  }
  return (
    <div className="settings-layout">
      <form
        className="card settings-card business-form"
        data-unsaved={dirty}
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        {STEPS.map((s, i) => (
          <div
            className="form-part"
            key={s.title}
            ref={(el) => {
              sections.current[i] = el;
            }}
          >
            <header className="form-part-head">
              <h2 tabIndex={-1}>{s.title}</h2>
              <p>{STEP_INTROS[i]}</p>
            </header>
            {parts[i]}
          </div>
        ))}
        {problems}
        <div className="form-footer sticky-footer">
          <span className="muted">
            {dirty ? "You have unsaved changes" : "Profile details"}
          </span>
          <Button type="submit" disabled={busy || saving}>
            {saving ? "Saving…" : "Save business"}
          </Button>
        </div>
      </form>
      <StepNav page steps={STEPS} current={step} onSelect={jumpTo} />
    </div>
  );
}
export function BusinessWorkspace() {
  const { businessId } = useParams<{ businessId: string }>();
  const { db } = useData();
  const b = db?.businesses.find((b) => b.id === businessId);
  if (!b || !db)
    return (
      <Empty
        title="Business not found"
        description="Return to client businesses to select a workspace."
      >
        <Link href="/businesses" className="btn primary">
          Client businesses
        </Link>
      </Empty>
    );
  return (
    <>
      <PageHeading
        eyebrow={`${b.industry.toUpperCase()}${b.isSuper ? `${b.industry ? " · " : ""}SUPER BUSINESS` : ""}`}
        title={b.name}
      >
        <Link href={`/businesses/${b.id}/settings`} className="btn secondary">
          <Settings2 size={17} />
          Business settings
        </Link>
        {!b.archived && <CreateDocument businessId={b.id} />}
      </PageHeading>
      {b.archived && (
        <div className="info-note">
          This business is archived. Historical documents remain available.
          Restore it from Client businesses to resume work.
        </div>
      )}
      <div className="business-overview card">
        <BusinessMark business={b} />
        <div className="workspace-shortcuts">
          <Link href={`/businesses/${b.id}/customers`}>
            <Users size={20} />
            <strong>
              {db.customers.filter((c) => c.businessId === b.id).length}{" "}
              customers
            </strong>
            <ArrowUpRight size={16} />
          </Link>
          <Link href={`/businesses/${b.id}/items`}>
            <Package size={20} />
            <strong>
              {db.items.filter((i) => i.businessId === b.id).length} items &
              services
            </strong>
            <ArrowUpRight size={16} />
          </Link>
        </div>
      </div>
      <DocumentList businessId={b.id} />
    </>
  );
}
export function BusinessSettings() {
  const { businessId } = useParams<{ businessId: string }>();
  const { db } = useData();
  const b = db?.businesses.find((b) => b.id === businessId);
  if (!b)
    return (
      <Empty
        title="Business not found"
        description="Choose an existing business."
      />
    );
  return (
    <>
      <Link className="back-link" href={`/businesses/${b.id}`}>
        <ArrowLeft size={16} />
        Business workspace
      </Link>
      <PageHeading title="Business settings" />
      <div className="info-note">
        <Building2 size={20} />
        Issued documents retain their original details when this profile
        changes.
      </div>
      <BusinessForm key={`${b.id}-${b.archived}`} initial={b} />
      <MailSettingsCard key={`mail-${b.id}`} business={b} />
    </>
  );
}
