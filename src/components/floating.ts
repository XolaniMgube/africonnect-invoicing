"use client";
import { useLayoutEffect, type RefObject } from "react";

/**
 * Where a floating menu is rendered: inside an open dialog when the anchor is
 * in one (so the dialog's focus trap and outside-click rules leave it alone),
 * otherwise on <body>. Menus are `position: fixed`, and dialogs are centred
 * without transforms, so they are never clipped by a scrolling parent.
 */
export function floatingRoot(anchor: HTMLElement | null): HTMLElement | null {
  if (typeof document === "undefined") return null;
  return (anchor?.closest(".dialog") as HTMLElement | null) ?? document.body;
}

const GAP = 6;
const EDGE = 8;
const MAX_HEIGHT = 360;

/**
 * While `open`, positions `menu` under (or, when there is no room, above)
 * `anchor`, keeps it there as the page scrolls or resizes, and calls
 * `onClose` on a pointer down anywhere else. Change `layoutKey` when the
 * menu's content changes size so it is measured again.
 */
export function useFloating(
  open: boolean,
  anchor: RefObject<HTMLElement | null>,
  menu: RefObject<HTMLElement | null>,
  onClose: () => void,
  minWidth = 0,
  layoutKey: unknown = null,
) {
  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const a = anchor.current;
      const m = menu.current;
      if (!a || !m) return;
      const r = a.getBoundingClientRect();
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      // Full height before clamping: the menu plus whatever its list hides.
      const list = m.querySelector<HTMLElement>("[data-scroll]");
      const natural =
        m.offsetHeight + (list ? list.scrollHeight - list.clientHeight : 0);
      const below = vh - r.bottom - GAP - EDGE;
      const above = r.top - GAP - EDGE;
      const up = natural > below && above > below;
      const room = Math.min(MAX_HEIGHT, Math.max(120, up ? above : below));
      const width = Math.min(Math.max(r.width, minWidth), vw - EDGE * 2);
      const height = Math.min(natural, room);
      const left = Math.min(Math.max(EDGE, r.left), vw - EDGE - width);
      const top = up ? r.top - GAP - height : r.bottom + GAP;
      m.setAttribute("data-side", up ? "top" : "bottom");
      m.style.setProperty("left", `${left}px`);
      m.style.setProperty("top", `${top}px`);
      m.style.setProperty("width", `${width}px`);
      m.style.setProperty("max-height", `${room}px`);
    };
    place();
    let frame = 0;
    const schedule = (event?: Event) => {
      // Scrolling the menu's own list doesn't move the menu.
      if (event && menu.current?.contains(event.target as Node)) return;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(place);
    };
    const outside = (event: PointerEvent) => {
      const target = event.target as Node;
      if (anchor.current?.contains(target) || menu.current?.contains(target))
        return;
      onClose();
    };
    window.addEventListener("resize", schedule);
    window.addEventListener("scroll", schedule, true);
    document.addEventListener("pointerdown", outside, true);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", schedule);
      window.removeEventListener("scroll", schedule, true);
      document.removeEventListener("pointerdown", outside, true);
    };
  }, [open, anchor, menu, onClose, minWidth, layoutKey]);
}
