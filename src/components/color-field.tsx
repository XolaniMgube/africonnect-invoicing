"use client";
import { useCallback, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { floatingRoot, useFloating } from "./floating";
import {
  hexFromPaste,
  hexText,
  hexToRgb,
  hsvToRgb,
  rgbToHex,
  rgbToHsv,
  toHex,
} from "@/domain/colors";

/** Quick picks: the default greys and calm, print-friendly tones. */
const PRESETS = [
  "#2E3A46",
  "#6B7785",
  "#3F3F46",
  "#1F3A5F",
  "#2F5D50",
  "#5B3A55",
  "#7A4B2A",
  "#8C6D3F",
];

/**
 * A colour as a hex code (#RRGGBB) only: type or paste it in the box (a
 * missing # is added, extra ones dropped), or open the swatch for a
 * saturation/brightness square, a hue slider and quick picks.
 */
export function ColorField({
  value,
  onChange,
  id,
  disabled,
  "aria-label": ariaLabel,
  "aria-describedby": describedBy,
}: {
  value: string;
  onChange: (hex: string) => void;
  id?: string;
  disabled?: boolean;
  "aria-label"?: string;
  "aria-describedby"?: string;
}) {
  const wrap = useRef<HTMLDivElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const area = useRef<HTMLDivElement>(null);
  const [text, setText] = useState(() => value.toUpperCase());
  const [shownFor, setShownFor] = useState(value);
  if (value !== shownFor) {
    setShownFor(value);
    setText(value.toUpperCase());
  }
  // Kept while the picker is open, so greys don't lose the chosen hue.
  const [hsv, setHsv] = useState<[number, number, number]>([0, 0, 0]);
  const [open, setOpen] = useState(false);
  const [root, setRoot] = useState<HTMLElement | null>(null);
  const close = useCallback((refocus = false) => {
    setOpen(false);
    if (refocus) toggle.current?.focus();
  }, []);
  const dismiss = useCallback(() => close(), [close]);
  useFloating(open, wrap, menu, dismiss, 248);

  function commit(hex: string) {
    setText(hex);
    if (hex !== value.toUpperCase()) onChange(hex);
  }
  function show() {
    setHsv(rgbToHsv(hexToRgb(toHex(value) ?? "#000000")));
    setRoot(floatingRoot(wrap.current));
    setOpen(true);
  }
  function pick(next: [number, number, number]) {
    setHsv(next);
    commit(rgbToHex(hsvToRgb(...next)));
  }
  function fromPointer(event: React.PointerEvent) {
    const box = area.current?.getBoundingClientRect();
    if (!box) return;
    const s = Math.min(1, Math.max(0, (event.clientX - box.left) / box.width));
    const v = Math.min(
      1,
      Math.max(0, 1 - (event.clientY - box.top) / box.height),
    );
    pick([hsv[0], s, v]);
  }
  function onAreaKey(event: React.KeyboardEvent) {
    const step = event.shiftKey ? 0.1 : 0.01;
    const [h, s, v] = hsv;
    const moves: Record<string, [number, number, number]> = {
      ArrowLeft: [h, Math.max(0, s - step), v],
      ArrowRight: [h, Math.min(1, s + step), v],
      ArrowUp: [h, s, Math.min(1, v + step)],
      ArrowDown: [h, s, Math.max(0, v - step)],
    };
    if (!moves[event.key]) return;
    event.preventDefault();
    pick(moves[event.key]);
  }

  return (
    <div
      className="color-input"
      ref={wrap}
      data-open={open || undefined}
      onKeyDown={(e) => {
        if (open && e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          close();
        }
      }}
    >
      <button
        ref={toggle}
        type="button"
        className="color-swatch"
        style={{ background: toHex(value) ?? "#ffffff" }}
        aria-label="Pick a colour"
        aria-haspopup="dialog"
        aria-expanded={open}
        disabled={disabled}
        onClick={() => (open ? close() : show())}
      />
      <input
        id={id}
        type="text"
        value={text}
        autoComplete="off"
        spellCheck={false}
        placeholder="#000000"
        disabled={disabled}
        aria-label={ariaLabel}
        aria-describedby={describedBy}
        onChange={(e) => {
          const next = hexText(e.target.value);
          setText(next);
          const hex = toHex(next);
          if (hex && next.length === 7) commit(hex);
        }}
        onPaste={(e) => {
          const hex = hexFromPaste(e.clipboardData.getData("text"));
          if (!hex) return; // let the box keep only what looks like a code
          e.preventDefault();
          commit(hex);
        }}
        // A short code (#ABC) is expanded; anything incomplete goes back.
        onBlur={() => {
          const hex = toHex(text);
          if (hex) commit(hex);
          else setText(value.toUpperCase());
        }}
      />
      {open &&
        root &&
        createPortal(
          <div
            ref={menu}
            className="color-menu"
            role="dialog"
            aria-label="Pick a colour"
            onBlur={(e) => {
              const next = e.relatedTarget as Node | null;
              if (
                next &&
                !menu.current?.contains(next) &&
                !wrap.current?.contains(next)
              )
                close();
            }}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.preventDefault();
                e.stopPropagation();
                close(true);
              }
            }}
          >
            <div
              ref={area}
              className="color-area"
              style={{ background: rgbToHex(hsvToRgb(hsv[0], 1, 1)) }}
              role="slider"
              tabIndex={0}
              aria-label="Saturation and brightness"
              aria-valuetext={text}
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture(e.pointerId);
                fromPointer(e);
              }}
              onPointerMove={(e) => {
                if (e.currentTarget.hasPointerCapture(e.pointerId))
                  fromPointer(e);
              }}
              onKeyDown={onAreaKey}
            >
              <span
                className="color-thumb"
                style={{
                  left: `${hsv[1] * 100}%`,
                  top: `${(1 - hsv[2]) * 100}%`,
                  background: toHex(value) ?? "#000",
                }}
              />
            </div>
            <input
              type="range"
              className="color-hue"
              min={0}
              max={359}
              value={Math.round(hsv[0])}
              aria-label="Hue"
              onChange={(e) => pick([Number(e.target.value), hsv[1], hsv[2]])}
            />
            <div className="color-presets">
              {PRESETS.map((hex) => (
                <button
                  key={hex}
                  type="button"
                  style={{ background: hex }}
                  aria-label={hex}
                  aria-pressed={hex === value.toUpperCase()}
                  onClick={() => {
                    setHsv(rgbToHsv(hexToRgb(hex)));
                    commit(hex);
                  }}
                />
              ))}
            </div>
            <p className="color-code">{text}</p>
          </div>,
          root,
        )}
    </div>
  );
}
