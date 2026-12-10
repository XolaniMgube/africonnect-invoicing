"use client";
import { X } from "lucide-react";
import { Field } from "@/components/ui";
import {
  isEmail,
  parseRecipients,
} from "../../supabase/functions/_shared/invoice-email";

/** CC addresses: chips (removable) plus a box for more. */
export type CcValue = { chips: string[]; draft: string };

/** The addresses to send to: the chips and whatever is typed in the box. */
export const ccAddresses = ({ chips, draft }: CcValue) =>
  parseRecipients([...chips, draft].join(","));

/** A business's default CC addresses, minus the main recipient. */
export const defaultCcFor = (
  business: { defaultCc: string[] },
  to: string,
): CcValue => ({
  chips: business.defaultCc.filter(
    (e) => e.trim().toLowerCase() !== to.trim().toLowerCase(),
  ),
  draft: "",
});

/** Valid typed addresses become chips; anything else stays in the box. */
function settle({ chips, draft }: CcValue): CcValue {
  const typed = parseRecipients(draft);
  return {
    chips: parseRecipients(
      [...chips, ...typed.filter((e) => isEmail(e))].join(","),
    ),
    draft: typed.filter((e) => !isEmail(e)).join(", "),
  };
}

/**
 * The business's default CC addresses start as chips; each can be removed
 * for this email. Typed addresses become chips on Enter or comma; anything
 * left in the box is still included (and checked) when sending. (Not on
 * leaving the box: the field would grow under a click on Send.)
 */
export function CcField({
  value,
  onChange,
}: {
  value: CcValue;
  onChange: (value: CcValue) => void;
}) {
  const commit = () => value.draft.trim() && onChange(settle(value));
  return (
    <Field
      label="CC (optional)"
      size="md"
      hint="The business’s default CC addresses are added; remove any you don’t want for this email."
    >
      <div className="cc-field">
        {value.chips.map((email) => (
          <span key={email} className="cc-chip">
            {email}
            <button
              type="button"
              aria-label={`Remove ${email}`}
              onClick={() =>
                onChange({
                  ...value,
                  chips: value.chips.filter((c) => c !== email),
                })
              }
            >
              <X size={14} />
            </button>
          </span>
        ))}
        <input
          value={value.draft}
          placeholder={value.chips.length ? "Add another" : ""}
          onChange={(e) => {
            const text = e.target.value;
            // A comma or space after an address turns it into a chip.
            if (/[,;\s]$/.test(text) && text.trim())
              onChange(settle({ ...value, draft: text }));
            else onChange({ ...value, draft: text });
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && value.draft.trim()) {
              e.preventDefault();
              commit();
            }
            if (e.key === "Backspace" && !value.draft && value.chips.length)
              onChange({ ...value, chips: value.chips.slice(0, -1) });
          }}
        />
      </div>
    </Field>
  );
}
