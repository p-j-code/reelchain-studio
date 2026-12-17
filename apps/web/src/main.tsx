import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import App from "./App.tsx";
import "./styles/index.css";
import { useAiAnimationsStore } from "./store/aiAnimations.ts";
import {
  setAiAnimations,
  adaptAiToDef,
  type CssAnimationDef,
} from "@reelchain/shared";
// v0.36 Phase B4 — scheduled auto-backup (opt-in, fire-and-forget on boot).
import { maybeRunScheduledBackup } from "./lib/vault/scheduledBackup.ts";

// v0.32 Phase A1 — mirror the AI animations store into the shared-
// package registry. The renderer (cssAnimationLibrary.ts ▸
// getCssAnimation; compositionRenderer.ts ▸ <style>-block collector)
// reads from the shared registry — it has no knowledge of zustand.
// Subscribing keeps the two in sync — every store change re-publishes
// the adapted map. The subscribe call returns an unsubscribe; we
// deliberately keep the subscription alive for the lifetime of the
// page, no cleanup needed.
function publishAiAnimations(): void {
  const state = useAiAnimationsStore.getState();
  const adapted: Record<string, CssAnimationDef> = {};
  for (const ai of Object.values(state.animations)) {
    adapted[ai.id] = adaptAiToDef(ai);
  }
  setAiAnimations(adapted);
}
publishAiAnimations();
useAiAnimationsStore.subscribe(publishAiAnimations);

// v0.36 Phase B4 — auto-backup boot check. Fire-and-forget: the
// function decides internally whether to run (opt-in flag + 24h gate
// + folder connection). Defensive .catch on the promise — the function
// is designed not to throw, but an unexpected DOMException would
// otherwise bubble to an unhandled-rejection warning. No await: boot
// path must not block on IndexedDB / FSA permission checks.
maybeRunScheduledBackup().catch((err) => {
  console.warn("[scheduledBackup] boot run failed:", err);
});

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </React.StrictMode>,
);
