// A short first-run walkthrough. Shown once, and again from "Take the tour" in the Shortcuts window.
import { useState } from "react";

const STEPS = [
  { title: "Welcome to PanelPolyglot", body: "It reads the text on a comic page, wipes it out, translates it and letters the translation back into the speech bubbles. This tour takes about a minute." },
  { title: "1. Open a page", body: "Click Open images (or press Ctrl+O). You can pick pictures, a PDF, or a comic file (CBZ or CBR). Each page is scanned the first time you open it." },
  { title: "2. Check each bubble", body: "Every speech bubble becomes a text box you can drag, resize and rotate. Click it to change the wording, font, colours, outline, curve or slant. Use Translate again, Read again or Compare if a bubble came out wrong." },
  { title: "3. Choose your services", body: "In Settings pick which services read and translate the text and paste in your keys. Press Test my setup to find out right away whether each key works. Nothing is needed to try the offline options." },
  { title: "4. Save your work", body: "Save project keeps everything editable. Save image, Export folder, CBZ or PDF give you the finished pages. Batch can redo many pages at once, and Watch folder translates new files by itself." },
] as const;

export function Tour({ onDone }: { onDone(): void }) {
  const [i, setI] = useState(0);
  const step = STEPS[i]!;
  const last = i === STEPS.length - 1;
  return (
    <div className="modal-bg" onPointerDown={onDone}>
      <div className="modal" style={{ width: 460 }} role="dialog" aria-label="Welcome tour" onPointerDown={(e) => e.stopPropagation()}>
        <h2>{step.title}</h2>
        <p style={{ fontSize: 14, lineHeight: 1.5, margin: "0 0 16px" }}>{step.body}</p>
        <div className="row">
          <span className="muted" style={{ fontSize: 12 }}>Step {i + 1} of {STEPS.length}</span>
          <span className="grow" />
          {!last && <button className="btn" onClick={onDone}>Skip</button>}
          {i > 0 && <button className="btn" onClick={() => setI(i - 1)}>Back</button>}
          <button className="btn primary" autoFocus onClick={() => (last ? onDone() : setI(i + 1))}>{last ? "Start translating" : "Next"}</button>
        </div>
      </div>
    </div>
  );
}
