// v0.13 — Transcribe master video panel.
//
// Renders inside AssetsStep's MasterFootageSection, immediately after
// the cropper. Lets the user pull real spoken-word timing from the
// uploaded master so captions match real audio (not planned script timing).
//
// Two paths:
//   - Free path: copy a prompt → paste into Claude.ai/ChatGPT/Gemini
//     with the master video uploaded → paste the JSON response back
//   - Auto path: paste a Groq API key (free tier), one-click transcribe

import { useMemo, useRef, useState } from "react";
import {
  buildTranscriptionPrompt,
  copyToClipboard,
  parseTranscriptResponse,
  transcribeWithGroq,
  type ContentPiece,
  type MasterTranscript,
  type TranscriptAlignmentMode,
} from "@reelchain/shared";
import { Button } from "./Button.tsx";
import { Card } from "./Card.tsx";
import { PipelineProgressBanner } from "./PipelineProgressBanner.tsx";
import { getBlob } from "../../lib/blobStore.ts";
import { extractAudio } from "../../lib/extractAudio.ts";
import { usePieceStore } from "../../store/piece.ts";
// v0.17 — Phase-4 auto-derivation. Fires after every successful
// transcribe (manual paste OR Groq) and runs the full pipeline (or
// the diff-banner deferral, depending on policy).
import {
  runFullDerivation,
  type DerivationResult,
} from "../../lib/runFullDerivation.ts";

interface Props {
  piece: ContentPiece;
  /**
   * v0.34 — when true, skip the auto-fire of runFullDerivation after a
   * successful transcribe. Quick Start sets this true: the user lands
   * at AssembleStep with scenes populated (built by QuickStartPage's
   * own buildScenesFromFirstUploadTranscript call on Continue) but
   * Stage 1 NOT yet run, so they review and explicitly click "Run
   * Stage 1". Defaults to false to preserve v0.13+ behaviour — every
   * existing call site (AssetsStep) continues to auto-derive.
   */
  suppressDerivation?: boolean;
}

type Mode = "idle" | "manual" | "auto" | "preview";

function formatMB(bytes: number): string {
  return (bytes / 1024 / 1024).toFixed(1) + " MB";
}

export function TranscribeMasterPanel({
  piece,
  suppressDerivation = false,
}: Props) {
  const setMasterTranscript = usePieceStore((s) => s.setMasterTranscript);
  const clearMasterTranscript = usePieceStore((s) => s.clearMasterTranscript);
  const applyTranscriptToScenes = usePieceStore(
    (s) => s.applyTranscriptToScenes,
  );

  const master = piece.masterFootage;
  const transcript = master?.transcript;
  const isStale =
    transcript && master && transcript.sourceFileRef !== master.fileRef;

  const [mode, setMode] = useState<Mode>(transcript ? "preview" : "idle");
  const [pastedJson, setPastedJson] = useState("");
  const [groqKey, setGroqKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [busyStatus, setBusyStatus] = useState<string | null>(null);
  const [busyProgress, setBusyProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [alignMode, setAlignMode] = useState<TranscriptAlignmentMode>("auto");
  const [rewriteCaptions, setRewriteCaptions] = useState(true);
  const [applyMessage, setApplyMessage] = useState<string | null>(null);
  const [copyState, setCopyState] = useState<"idle" | "ok" | "fail">("idle");
  // v0.17 — Phase-4 auto-derivation status, surfaced as a small inline
  // banner under the preview block. Cleared on next user action.
  const [deriveStatus, setDeriveStatus] = useState<string | null>(null);

  const promptText = useMemo(() => buildTranscriptionPrompt(piece), [piece]);
  const promptPreRef = useRef<HTMLPreElement | null>(null);

  // v0.17 — Translate a DerivationResult into a one-line user-facing
  // message. The full diff lives on piece.pendingMasterChange and is
  // surfaced via the MasterChangeBanner; this is just the immediate
  // confirmation under the transcribe panel.
  function describeDeriveResult(result: DerivationResult): string {
    if (result.status === "ran" && !result.failedStage) {
      const ms = result.durationMs ?? 0;
      const ranCount = result.ranStages?.length ?? 0;
      return `✓ Reel derived (${ranCount} stages, ${(ms / 1000).toFixed(1)}s). Open AssembleStep to preview.`;
    }
    if (result.status === "ran" && result.failedStage) {
      return `⚠ ${result.failedStage} failed: ${result.failedError ?? "unknown"}. Re-run that stage manually in AssembleStep.`;
    }
    if (result.status === "deferred_to_user") {
      return "Master change saved. Review the diff banner to apply.";
    }
    if (result.status === "skipped" && result.reason === "no_api_key") {
      return "Master saved. Run the assembler pipeline manually in AssembleStep when ready (no AI key configured).";
    }
    if (result.status === "skipped" && result.reason === "policy_off") {
      return "Master saved. Auto-derive is off — run the pipeline manually when ready.";
    }
    return "Master saved.";
  }

  if (!master) return null;

  function handleApplyPaste() {
    setError(null);
    const result = parseTranscriptResponse(pastedJson);
    if (!result.segments.length) {
      const baseMsg = result.warnings.length
        ? result.warnings.join("; ")
        : "Could not parse any segments from that JSON.";
      setError(
        baseMsg +
          " — check the first character is { (or [) and the AI didn't add prose. Open DevTools → Console for the full input.",
      );
      console.warn("[v0.13] parseTranscriptResponse warnings:", result.warnings);
      console.warn("[v0.13] raw paste was:", pastedJson.slice(0, 500));
      return;
    }
    const t: MasterTranscript = {
      createdAt: new Date().toISOString(),
      source: "manual_paste",
      language: result.language ?? undefined,
      sourceFileRef: master!.fileRef,
      segments: result.segments,
    };
    // v0.17 — capture old transcript BEFORE the store mutation so
    // runFullDerivation can diff against it.
    const oldTranscript = piece.masterFootage?.transcript;
    const ok = setMasterTranscript(t);
    if (!ok) {
      setError(
        "Could not save transcript — the master video reference doesn't match. " +
          "This usually means you re-uploaded a new master video. Discard transcript and try again.",
      );
      return;
    }
    setMode("preview");
    setApplyMessage(
      `✓ Saved ${result.segments.length} segments (language: ${result.language || "auto"})`,
    );
    setTimeout(() => setApplyMessage(null), 4000);
    // v0.17 — fire-and-forget the full derivation pipeline.
    // v0.34 — Quick Start opts out via suppressDerivation: it does its
    // own MERGE (buildScenesFromFirstUploadTranscript +
    // setStoryboardScenes) on Continue, and explicitly does NOT want
    // the AI stages to auto-run. Both the status banner and the call
    // sit behind the same gate — otherwise the user would see
    // "Running auto-derivation…" forever with nothing actually running.
    if (!suppressDerivation) {
      setDeriveStatus("⚡ Running auto-derivation…");
      void runFullDerivation({
        pieceId: piece.id,
        newTranscript: t,
        oldTranscript,
      })
        .then((result) => setDeriveStatus(describeDeriveResult(result)))
        .catch((e) => {
          const msg = e instanceof Error ? e.message : String(e);
          setDeriveStatus(`⚠ Auto-derivation error: ${msg}`);
        });
    }
  }

  async function handleAutoTranscribe() {
    setError(null);
    setBusy(true);
    setBusyStatus("Reading master video from storage…");
    setBusyProgress(null);
    try {
      const masterBlob = await getBlob(master!.fileRef);
      if (!masterBlob) throw new Error("Master video not found in storage.");

      // Groq Whisper has a 25 MB upload limit. If the master is over,
      // extract audio first — talking-head audio at 32 kbps Opus is
      // typically ~5% of the original video size, so a 100 MB video
      // becomes a ~500 KB audio file that Whisper happily accepts.
      const GROQ_LIMIT_BYTES = 25 * 1024 * 1024;
      let toSend: Blob = masterBlob;
      if (masterBlob.size > GROQ_LIMIT_BYTES) {
        setBusyStatus(
          `Master is ${formatMB(masterBlob.size)} — Groq's limit is 25 MB. Extracting audio first…`,
        );
        const audioBlob = await extractAudio({
          videoBlob: masterBlob,
          onStatus: setBusyStatus,
          onProgress: setBusyProgress,
        });
        if (audioBlob.size > GROQ_LIMIT_BYTES) {
          throw new Error(
            `Even the extracted audio is ${formatMB(audioBlob.size)}, over Groq's 25 MB cap. ` +
              "Trim the master video first, or use Option A (free path).",
          );
        }
        setBusyStatus(
          `Audio extracted (${formatMB(audioBlob.size)}). Sending to Groq…`,
        );
        setBusyProgress(null);
        toSend = audioBlob;
      } else {
        setBusyStatus(
          `Master is ${formatMB(masterBlob.size)} — sending directly to Groq…`,
        );
      }

      const result = await transcribeWithGroq(toSend, groqKey, {});
      if (result.segments.length === 0) {
        throw new Error(
          "Groq returned no segments. Likely the audio track is silent or unreadable.",
        );
      }
      const t: MasterTranscript = {
        createdAt: new Date().toISOString(),
        source: "groq_whisper",
        language: result.language ?? undefined,
        sourceFileRef: master!.fileRef,
        segments: result.segments,
      };
      // v0.17 — capture before mutation, same pattern as the manual path.
      const oldTranscript = piece.masterFootage?.transcript;
      const ok = setMasterTranscript(t);
      if (!ok) {
        throw new Error(
          "Master video reference mismatch — likely the file was changed mid-flow.",
        );
      }
      setMode("preview");
      setApplyMessage(`✓ Transcribed ${result.segments.length} segments`);
      setTimeout(() => setApplyMessage(null), 4000);
      // v0.17 — fire the full derivation pipeline (or banner deferral).
      // v0.34 — Quick Start opts out via suppressDerivation; see the
      // manual-paste handler above for the rationale. Status banner
      // and call must be gated together.
      if (!suppressDerivation) {
        setDeriveStatus("⚡ Running auto-derivation…");
        void runFullDerivation({
          pieceId: piece.id,
          newTranscript: t,
          oldTranscript,
        })
          .then((r) => setDeriveStatus(describeDeriveResult(r)))
          .catch((e) => {
            const msg = e instanceof Error ? e.message : String(e);
            setDeriveStatus(`⚠ Auto-derivation error: ${msg}`);
          });
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      // Translate common Groq HTTP errors into actionable text.
      if (/401|invalid_api_key|unauthorized/i.test(msg)) {
        setError(
          "Groq rejected the API key (401). Check the key at console.groq.com — it should start with gsk_ and have audio permissions.",
        );
      } else if (/413|too large|payload/i.test(msg)) {
        setError(
          "File still too big for Groq even after audio extraction. Trim the video first, or use Option A.",
        );
      } else if (/429|rate.?limit/i.test(msg)) {
        setError(
          "Groq rate-limited the request (429). Free tier allows a few requests per minute — wait 60s and retry.",
        );
      } else if (/network|fetch|cors/i.test(msg)) {
        setError(
          "Network error reaching Groq. Check your connection. If you see CORS in the console, you may be on a corporate firewall.",
        );
      } else {
        setError(msg);
      }
      console.error("[v0.13] Groq transcribe failed:", e);
    } finally {
      setBusy(false);
      setBusyStatus(null);
      setBusyProgress(null);
    }
  }

  function handleApplyToScenes() {
    setApplyMessage(null);
    const warnings = applyTranscriptToScenes(alignMode, rewriteCaptions);
    setApplyMessage(
      warnings.length === 0
        ? "✓ Re-timed scenes from transcript"
        : "Done with warnings: " + warnings.join("; "),
    );
  }

  return (
    <Card eyebrow="v0.13 · Master video transcript" className="mt-6">
      {transcript && !isStale && (
        <div className="text-sm text-ink/70 mb-3">
          {transcript.segments.length} segments · {transcript.source}
          {transcript.language ? ` · ${transcript.language}` : ""}
        </div>
      )}
      {isStale && (
        <div className="text-sm text-red-600 mb-3">
          Transcript is stale — master video changed. Re-transcribe.
        </div>
      )}
      {applyMessage && (
        <div className="text-sm text-green-700 bg-green-50 border border-green-200 rounded p-2 mb-3">
          {applyMessage}
        </div>
      )}

      {mode === "idle" && (
        <div className="space-y-3">
          <p className="text-ink/80">
            Pull real spoken timing from the master video so captions match
            actual audio, not the planned script. Pick a path:
          </p>
          <div className="flex gap-2 flex-wrap">
            <Button variant="bone" onClick={() => setMode("manual")}>
              Free path · paste from AI chat
            </Button>
            <Button variant="bone" onClick={() => setMode("auto")}>
              Auto · Groq Whisper API key
            </Button>
          </div>
        </div>
      )}

      {mode === "manual" && (
        <div className="space-y-3">
          <div className="rounded border border-gold/40 bg-gold/10 p-3 text-sm">
            <strong>Recommended AI chats for video:</strong>
            <ul className="list-disc list-inside mt-1 space-y-0.5">
              <li>
                <a
                  href="https://aistudio.google.com"
                  target="_blank"
                  rel="noreferrer"
                  className="text-gold-deep underline"
                >
                  Google AI Studio (Gemini 2.0)
                </a>{" "}
                — best free video support, no paid plan needed
              </li>
              <li>
                Claude.ai — works on Pro plan; free tier may refuse video
              </li>
              <li>
                ChatGPT — Plus plan only for video
              </li>
            </ul>
          </div>
          <ol className="list-decimal list-inside text-ink/80 space-y-1">
            <li>Open one of the chats above in another tab</li>
            <li>Upload your master video (drag-drop or attach button)</li>
            <li>Copy the prompt below and paste it into the chat</li>
            <li>Send → wait for response → copy their JSON output</li>
            <li>Paste the JSON into the textarea below and click Apply</li>
          </ol>
          <details className="rounded border border-ink/15 bg-bone/40 p-2">
            <summary className="cursor-pointer font-mono text-xs">
              Show / copy prompt
            </summary>
            <pre
              ref={promptPreRef}
              className="mt-2 max-h-60 overflow-auto whitespace-pre-wrap text-xs text-ink/80 select-text"
            >
              {promptText}
            </pre>
            <div className="flex gap-2 mt-2 flex-wrap">
              <Button
                variant="bone"
                onClick={async () => {
                  const ok = await copyToClipboard(promptText);
                  setCopyState(ok ? "ok" : "fail");
                  setTimeout(() => setCopyState("idle"), 2000);
                }}
              >
                {copyState === "ok"
                  ? "✓ Copied!"
                  : copyState === "fail"
                    ? "Auto-copy blocked — use Select all"
                    : "Copy prompt"}
              </Button>
              <Button
                variant="bone"
                onClick={() => {
                  // Manual fallback: select the entire <pre> block so user
                  // can ⌘A / ⌘C themselves. Works even when clipboard API
                  // is locked down.
                  const el = promptPreRef.current;
                  if (!el) return;
                  const range = document.createRange();
                  range.selectNodeContents(el);
                  const sel = window.getSelection();
                  sel?.removeAllRanges();
                  sel?.addRange(range);
                }}
              >
                Select all (then ⌘C / Ctrl+C)
              </Button>
            </div>
          </details>
          <textarea
            rows={8}
            className="w-full rounded border border-ink/20 p-2 font-mono text-xs"
            placeholder='Paste {"language": "...", "segments": [...]} here'
            value={pastedJson}
            onChange={(e) => setPastedJson(e.target.value)}
          />
          {error && (
            <div className="text-sm text-red-700 bg-red-50 border border-red-200 rounded p-2">
              {error}
            </div>
          )}
          <div className="flex gap-2">
            <Button
              variant="gold"
              onClick={handleApplyPaste}
              disabled={!pastedJson.trim()}
            >
              Apply transcript
            </Button>
            <Button variant="bone" onClick={() => setMode("idle")}>
              Back
            </Button>
          </div>
        </div>
      )}

      {mode === "auto" && (
        <div className="space-y-3">
          <div className="rounded border border-gold/40 bg-gold/10 p-3 text-sm">
            <strong>How this works:</strong> sends your master video's audio
            (not the whole video) directly to Groq's free Whisper endpoint.
            Audio is extracted in your browser first if the master is over
            25 MB — same browser you're using right now, no upload to our
            servers. Your API key is sent only to Groq.
          </div>
          <p className="text-ink/80">
            Get a free Groq API key at{" "}
            <a
              href="https://console.groq.com/keys"
              target="_blank"
              rel="noreferrer"
              className="text-gold-deep underline"
            >
              console.groq.com/keys
            </a>{" "}
            (free tier is generous — 28,800 audio seconds/day).
          </p>
          <div className="text-xs text-ink/60 font-mono">
            Master video: {formatMB(master.fileMeta.sizeBytes)}
            {master.fileMeta.sizeBytes > 25 * 1024 * 1024 && (
              <> · over 25 MB → audio will be extracted first</>
            )}
          </div>
          <input
            type="password"
            placeholder="gsk_..."
            className="w-full rounded border border-ink/20 p-2 font-mono"
            value={groqKey}
            onChange={(e) => setGroqKey(e.target.value)}
            disabled={busy}
          />
          {busyStatus && (
            <div className="text-sm text-ink/80 bg-bone/40 border border-ink/15 rounded p-2">
              <div>{busyStatus}</div>
              {busyProgress !== null && (
                <div className="mt-1 h-1.5 bg-ink/10 rounded overflow-hidden">
                  <div
                    className="h-full bg-gold transition-all"
                    style={{ width: `${Math.round(busyProgress * 100)}%` }}
                  />
                </div>
              )}
            </div>
          )}
          {error && (
            <div className="text-sm text-red-700 bg-red-50 border border-red-200 rounded p-2">
              {error}
            </div>
          )}
          <div className="flex gap-2">
            <Button
              variant="gold"
              onClick={handleAutoTranscribe}
              disabled={!groqKey.startsWith("gsk_") || busy}
            >
              {busy ? "Working…" : "Transcribe now"}
            </Button>
            <Button variant="bone" onClick={() => setMode("idle")} disabled={busy}>
              Back
            </Button>
          </div>
        </div>
      )}

      {mode === "preview" && transcript && (
        <div className="space-y-4">
          <details className="rounded border border-ink/15 bg-bone/40 p-2">
            <summary className="cursor-pointer text-sm">
              Segments ({transcript.segments.length})
            </summary>
            <ol className="mt-2 max-h-72 overflow-auto space-y-1 text-sm">
              {transcript.segments.map((s, i) => (
                <li
                  key={i}
                  className="flex gap-2 border-b border-ink/5 pb-1"
                >
                  <span className="font-mono text-xs text-ink/60 shrink-0 w-24">
                    {(s.startMs / 1000).toFixed(2)}–
                    {(s.endMs / 1000).toFixed(2)}s
                  </span>
                  <span className="text-ink/85">{s.text}</span>
                </li>
              ))}
            </ol>
          </details>

          <fieldset className="rounded border border-ink/15 p-3 space-y-2">
            <legend className="text-sm font-medium px-2">
              Apply to scenes
            </legend>
            <div className="flex flex-wrap gap-3 items-center text-sm">
              <label>
                Mode:{" "}
                <select
                  value={alignMode}
                  className="rounded border border-ink/20 p-1"
                  onChange={(e) =>
                    setAlignMode(e.target.value as TranscriptAlignmentMode)
                  }
                >
                  <option value="auto">Auto (recommended)</option>
                  <option value="respect_segment_count">
                    1:1 · segment per scene
                  </option>
                  <option value="respect_scene_count">
                    Group segments to fit scene count
                  </option>
                  <option value="transcript_drives">
                    Rebuild scenes from transcript (destructive)
                  </option>
                </select>
              </label>
              <label className="flex items-center gap-1">
                <input
                  type="checkbox"
                  checked={rewriteCaptions}
                  onChange={(e) => setRewriteCaptions(e.target.checked)}
                />
                Replace captionText with spoken text
              </label>
            </div>
            <div className="flex gap-2 flex-wrap">
              <Button variant="gold" onClick={handleApplyToScenes}>
                Re-time scenes
              </Button>
              {applyMessage && (
                <span className="text-sm text-ink/70 self-center">
                  {applyMessage}
                </span>
              )}
            </div>
          </fieldset>

          {/* v0.18 — Phase-5 live progress ribbon. Renders only while
              an auto-derivation is mid-flight (or just finished /
              just failed). Replaces the single-string status that
              v0.17 showed during the wait; the deriveStatus div
              below is kept for the final one-liner summary. */}
          <PipelineProgressBanner piece={piece} />

          {/* v0.17 — Phase-4 auto-derivation status (toast-equivalent
              for in-panel UX, no toast library is wired). Cleared by
              the user clicking "Re-transcribe" or "Discard transcript". */}
          {deriveStatus ? (
            <div className="rounded border border-gold/40 bg-gold/10 p-3 text-sm text-ink/85 font-mono">
              {deriveStatus}
            </div>
          ) : null}

          <div className="flex gap-2 flex-wrap">
            <Button
              variant="bone"
              onClick={() => {
                setMode("idle");
                setDeriveStatus(null);
              }}
            >
              Re-transcribe
            </Button>
            <Button
              variant="bone"
              onClick={() => {
                clearMasterTranscript();
                setMode("idle");
                setDeriveStatus(null);
              }}
            >
              Discard transcript
            </Button>
          </div>
        </div>
      )}
    </Card>
  );
}
