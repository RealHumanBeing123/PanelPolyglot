// Version number, "check for updates" and download / restart buttons.
import { useEffect, useState } from "react";
import type { UpdateStatus } from "../lib/ocrspace";

export function describeUpdate(s: UpdateStatus): string {
  switch (s.state) {
    case "checking": return "Checking…";
    case "available": return `Version ${s.version} is available.`;
    case "none": return "You have the newest version.";
    case "downloading": return `Downloading… ${s.percent ?? 0}%`;
    case "ready": return `Version ${s.version} is ready. Restart to install it.`;
    case "error": case "unsupported": return s.message ?? "Could not check for updates.";
    default: return "";
  }
}

export function UpdateControls() {
  const [st, setSt] = useState<UpdateStatus>({ state: "idle" });
  const [ver, setVer] = useState("");
  useEffect(() => {
    window.api.appVersion().then(setVer).catch(() => {});
    window.api.updateStatus().then(setSt).catch(() => {});
    return window.api.onUpdateStatus(setSt);
  }, []);
  const busy = st.state === "checking" || st.state === "downloading";
  return (
    <div>
      <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
        <span style={{ fontSize: 13 }}>Version {ver || "…"}</span>
        <button type="button" className="btn" disabled={busy} onClick={() => window.api.updateCheck().then(setSt)}>Check for updates</button>
        {st.state === "available" && <button type="button" className="btn primary" onClick={() => window.api.updateDownload().then(setSt)}>Download</button>}
        {st.state === "ready" && <button type="button" className="btn primary" onClick={() => window.api.updateInstall()}>Restart and install</button>}
      </div>
      <div className="hint" role="status">{describeUpdate(st)}</div>
    </div>
  );
}
