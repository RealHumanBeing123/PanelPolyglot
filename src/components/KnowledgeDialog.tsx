// Glossary (fixed translations for names and terms) and translation memory (what was translated before).
import { useMemo, useState } from "react";
import { glossaryFromText, glossaryToText, type GlossaryEntry, type Knowledge } from "../lib/knowledge";

interface Props { kb: Knowledge; onChange(kb: Knowledge): void; onClose(): void }

export function KnowledgeDialog({ kb, onChange, onClose }: Props) {
  const [tab, setTab] = useState<"glossary" | "memory" | "voices">("glossary");
  const [bulk, setBulk] = useState("");
  const [find, setFind] = useState("");
  const [sure, setSure] = useState(false);
  const [copied, setCopied] = useState(false);

  const setG = (g: GlossaryEntry[]) => onChange({ ...kb, glossary: g });
  const edit = (i: number, patch: Partial<GlossaryEntry>) => setG(kb.glossary.map((e, j) => (j === i ? { ...e, ...patch } : e)));
  const entries = useMemo(() => Object.entries(kb.memory).sort((a, b) => b[1].at - a[1].at), [kb.memory]);
  const shown = useMemo(() => {
    const q = find.trim().toLowerCase();
    return (q ? entries.filter(([, m]) => m.src.toLowerCase().includes(q) || m.to.toLowerCase().includes(q)) : entries).slice(0, 200);
  }, [entries, find]);
  const delMem = (k: string) => { const m = { ...kb.memory }; delete m[k]; onChange({ ...kb, memory: m }); };
  const addBulk = () => {
    const add = glossaryFromText(bulk);
    if (!add.length) return;
    const have = new Map(kb.glossary.map((e) => [e.from, e]));
    for (const e of add) have.set(e.from, e);
    setG([...have.values()]); setBulk("");
  };
  const copy = async () => { try { await navigator.clipboard.writeText(glossaryToText(kb.glossary)); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { /* clipboard blocked */ } };

  return (
    <div className="modal-bg" onPointerDown={onClose}>
      <div className="modal wide" role="dialog" aria-label="Glossary and memory" onPointerDown={(e) => e.stopPropagation()}>
        <h2>Glossary and memory</h2>
        <p className="muted" style={{ margin: "0 0 12px", fontSize: 13 }}>Both are saved on this computer and used for every page you translate.</p>
        <div className="seg" role="tablist" aria-label="Section" style={{ marginBottom: 14 }}>
          <button role="tab" aria-selected={tab === "glossary"} className={tab === "glossary" ? "on" : ""} onClick={() => setTab("glossary")}>Glossary ({kb.glossary.length})</button>
          <button role="tab" aria-selected={tab === "memory"} className={tab === "memory" ? "on" : ""} onClick={() => setTab("memory")}>Memory ({entries.length})</button>
          <button role="tab" aria-selected={tab === "voices"} className={tab === "voices" ? "on" : ""} onClick={() => setTab("voices")}>Voices ({kb.voices.length})</button>
        </div>

        {tab === "glossary" ? (
          <>
            <p style={{ fontSize: 13, margin: "0 0 10px" }}>Names and terms that must always come out the same way. They are swapped into the text before it is sent to any translation service, and also passed to the local AI.</p>
            <div className="kb-list" role="list">
              {kb.glossary.length === 0 && <p className="placeholder">No terms yet. Add one below, for example <b>ルフィ</b> → <b>Luffy</b>.</p>}
              {kb.glossary.map((e, i) => (
                <div className="kb-row" role="listitem" key={i}>
                  <input className="field" aria-label="Original term" placeholder="Original (ルフィ)" value={e.from} onChange={(ev) => edit(i, { from: ev.target.value })} />
                  <span aria-hidden="true">→</span>
                  <input className="field" aria-label="Translation" placeholder="Translation (Luffy)" value={e.to} onChange={(ev) => edit(i, { to: ev.target.value })} />
                  <button className="btn icon" aria-label={`Remove ${e.from || "term"}`} onClick={() => setG(kb.glossary.filter((_, j) => j !== i))}>✕</button>
                </div>
              ))}
            </div>
            <div className="row" style={{ margin: "10px 0 16px" }}>
              <button className="btn" onClick={() => setG([...kb.glossary, { from: "", to: "" }])}>Add a term</button>
              <button className="btn" disabled={!kb.glossary.length} onClick={copy}>{copied ? "Copied" : "Copy as text"}</button>
            </div>
            <label htmlFor="pp-bulk" style={{ fontSize: 13, fontWeight: 600 }}>Paste a list</label>
            <textarea id="pp-bulk" className="field" rows={4} placeholder={"ルフィ → Luffy\nゾロ → Zoro\nゴムゴムの → Gomu Gomu no"} value={bulk} onChange={(e) => setBulk(e.target.value)} />
            <div className="row" style={{ marginTop: 8 }}><button className="btn" disabled={!glossaryFromText(bulk).length} onClick={addBulk}>Add these terms</button><span className="muted" style={{ fontSize: 12 }}>One per line. Use → or = between the two parts.</span></div>
          </>
        ) : tab === "voices" ? (
          <>
            <p style={{ fontSize: 13, margin: "0 0 10px" }}>How each character talks. Pick a speaker on a text box and these notes are sent with it. Only the AI translators (Cohere, local AI) can use them; the other services ignore them.</p>
            <div className="kb-list" role="list">
              {kb.voices.length === 0 && <p className="placeholder">No characters yet. Add one, for example <b>Zoro</b> → <i>blunt, short sentences, no politeness</i>.</p>}
              {kb.voices.map((v, i) => (
                <div className="kb-row" role="listitem" key={i}>
                  <input className="field" aria-label="Character name" placeholder="Name" value={v.name} onChange={(e) => onChange({ ...kb, voices: kb.voices.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)) })} />
                  <span aria-hidden="true">→</span>
                  <input className="field" aria-label={`How ${v.name || "this character"} talks`} placeholder="How they talk" value={v.note} onChange={(e) => onChange({ ...kb, voices: kb.voices.map((x, j) => (j === i ? { ...x, note: e.target.value } : x)) })} />
                  <button className="btn icon" aria-label={`Remove ${v.name || "character"}`} onClick={() => onChange({ ...kb, voices: kb.voices.filter((_, j) => j !== i) })}>✕</button>
                </div>
              ))}
            </div>
            <div className="row" style={{ marginTop: 10 }}><button className="btn" onClick={() => onChange({ ...kb, voices: [...kb.voices, { name: "", note: "" }] })}>Add a character</button></div>
          </>
        ) : (
          <>
            <p style={{ fontSize: 13, margin: "0 0 10px" }}>Every translation you keep is remembered. When the same text appears on another page, it is filled in without calling the service. Change a translation in the editor and the new wording is remembered instead.</p>
            <input className="field" aria-label="Search memory" placeholder="Search the memory" style={{ width: "100%", marginBottom: 8 }} value={find} onChange={(e) => setFind(e.target.value)} />
            <div className="kb-list" role="list">
              {shown.length === 0 && <p className="placeholder">{entries.length ? "Nothing matches." : "Nothing remembered yet. Translate a page and its text will appear here."}</p>}
              {shown.map(([k, m]) => (
                <div className="kb-row mem" role="listitem" key={k}>
                  <span className="src" title={m.src}>{m.src}</span>
                  <span aria-hidden="true">→</span>
                  <input className="field" aria-label={`Translation of ${m.src}`} value={m.to} onChange={(ev) => onChange({ ...kb, memory: { ...kb.memory, [k]: { ...m, to: ev.target.value } } })} />
                  <button className="btn icon" aria-label={`Forget ${m.src}`} onClick={() => delMem(k)}>✕</button>
                </div>
              ))}
            </div>
            {entries.length > shown.length && !find && <p className="muted" style={{ fontSize: 12 }}>Showing the newest {shown.length}. Use search to find older ones.</p>}
            <div className="row" style={{ marginTop: 10 }}>
              {!sure
                ? <button className="btn danger" disabled={!entries.length} onClick={() => setSure(true)}>Clear the whole memory</button>
                : <><span style={{ fontSize: 13 }}>Forget all {entries.length} entries?</span><button className="btn danger" onClick={() => { onChange({ ...kb, memory: {} }); setSure(false); }}>Yes, clear it</button><button className="btn" onClick={() => setSure(false)}>Keep it</button></>}
            </div>
          </>
        )}
        <div className="row" style={{ justifyContent: "flex-end", marginTop: 18 }}><button className="btn primary" onClick={onClose}>Done</button></div>
      </div>
    </div>
  );
}
