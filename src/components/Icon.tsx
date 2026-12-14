// Small hand-drawn icon set (24x24, stroke only) so the app needs no icon library.
const P: Record<string, string> = {
  select: "M6 3l12 7.5-5.2 1.6L11 18z",
  brush: "M17.5 3.5l3 3-9.5 9.5-4 1 1-4z M6.5 17.5C5 17.5 4 18.6 4 20.5c2 0 3.5-.9 3.5-2.4",
  inpaint: "M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8z M18.5 15l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8z",
  eraser: "M4.5 14.5l8-9 7 6.5-5 6H9.5z M9 19.5h11",
  textbox: "M4 5h16v14H4z M9 9.5h6 M12 9.5V16",
  undo: "M9 7H4.5v4.5 M4.8 11A8 8 0 1 1 7 17.2",
  redo: "M15 7h4.5v4.5 M19.2 11A8 8 0 1 0 17 17.2",
  eye: "M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z M12 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z",
  open: "M3.5 7.5h6l2 2h9v9.5h-17z",
  save: "M5 4h11l3 3v13H5z M8 4v5h7V4 M8 20v-6h8v6",
  rescan: "M20 11A8 8 0 1 0 17.5 16.8 M20 4.5V11h-6.5",
  sliders: "M4 7h9 M17 7h3 M4 17h3 M11 17h9 M15 4.5v5 M9 14.5v5",
  trash: "M5 7h14 M9.5 7V4.5h5V7 M7 7l1 13h8l1-13",
  broom: "M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z M19 16l.7 2 2 .7-2 .7-.7 2-.7-2-2-.7 2-.7z",
  book: "M5 4.5h10a3 3 0 0 1 3 3V20H8a3 3 0 0 1-3-3z M5 17a3 3 0 0 1 3-3h10",
  batch: "M4 8l8-4 8 4-8 4z M4 12l8 4 8-4 M4 16l8 4 8-4",
  scan: "M4 8V5h3 M17 5h3v3 M20 16v3h-3 M7 19H4v-3 M8 12h8",
  language: "M4 6h9 M8.5 4v2 M6 6c0 3.5 3 6 6 7 M11 6c0 3.5-2.5 5.5-6 7 M13.5 20l4-9 4 9 M14.8 17h5.4",
  history: "M4 12a8 8 0 1 0 2.6-5.9 M4 4.5V8h3.5 M12 8v4.5l3 1.8",
};

export type IconName = keyof typeof P;

export function Icon({ name, size = 18 }: { name: IconName; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d={P[name]} />
    </svg>
  );
}
