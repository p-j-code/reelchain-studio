// v0.38-phase-3 — Per-scene out-transition picker.
//
// Lets the user pick Cut / Fade / Dissolve for the transition at the
// out-point of the selected scene, and a duration (250 / 500 / 750 ms)
// when Fade or Dissolve is chosen.
//
// The picker calls setSceneTransition from the piece store directly,
// following the pattern of StatusMoodPicker / SizePicker which also
// connect to the store internally rather than through a prop callback.
//
// Duration clamping: the effective duration is clamped to
//   floor(min(scene.durationSec, nextScene.durationSec) * 1000 / 2)
// so the transition never eats more than half of either adjacent
// scene. The UI shows the clamped value when the chosen duration
// would exceed the clamp.
//
// Security: the picker only emits values from fixed enum + integer
// sets. No user-authored strings ever reach the renderer or the CSS.

import { usePieceStore } from "../../store/piece.ts";
import type { Scene, TransitionSpec } from "@reelchain/shared";
import { computeFittedSceneTimeline } from "@reelchain/shared";

const TRANSITION_TYPES: { value: TransitionSpec["type"] | "cut"; label: string }[] = [
  { value: "cut", label: "Cut" },
  { value: "fade", label: "Fade" },
  { value: "dissolve", label: "Dissolve" },
];

const DURATION_OPTIONS: { value: 250 | 500 | 750; label: string }[] = [
  { value: 250, label: "250ms" },
  { value: 500, label: "500ms" },
  { value: 750, label: "750ms" },
];

function computeClampMs(
  fittedSceneDurSec: number,
  fittedNextSceneDurSec: number | null,
): number | null {
  if (fittedNextSceneDurSec == null) return null;
  return Math.floor(Math.min(fittedSceneDurSec, fittedNextSceneDurSec) * 1000 / 2);
}

export function TransitionPicker({ scene }: { scene: Scene }) {
  const setSceneTransition = usePieceStore((s) => s.setSceneTransition);
  const scenes = usePieceStore((s) => s.piece.storyboard?.scenes ?? []);
  // fix-r1-3: use fitted durations for the clamp display so the "Clamped to
  // Xms" label matches what the player and export actually render.
  const masterDurationMs = usePieceStore(
    (s) => s.piece.masterFootage?.fileMeta?.durationMs,
  );
  const masterDurationSec = typeof masterDurationMs === "number" ? masterDurationMs / 1000 : null;
  const { durationSecs: fittedDurationSecs } = computeFittedSceneTimeline(
    scenes as { durationSec: number }[],
    masterDurationSec,
  );

  const sceneIdx = scenes.findIndex((s) => s.id === scene.id);
  const nextScene = sceneIdx >= 0 ? scenes[sceneIdx + 1] : undefined;
  const isLastScene = !nextScene;

  const currentType: TransitionSpec["type"] | "cut" =
    scene.outTransition?.type ?? "cut";
  const currentDurationMs: 250 | 500 | 750 =
    scene.outTransition?.durationMs === 750
      ? 750
      : scene.outTransition?.durationMs === 500
        ? 500
        : 250;

  const fittedSceneDur = sceneIdx >= 0 ? (fittedDurationSecs[sceneIdx] ?? scene.durationSec) : scene.durationSec;
  const fittedNextDur = sceneIdx >= 0 && sceneIdx + 1 < fittedDurationSecs.length
    ? fittedDurationSecs[sceneIdx + 1]
    : null;
  const clampMs = computeClampMs(
    fittedSceneDur,
    fittedNextDur,
  );
  const effectiveDurationMs =
    clampMs != null ? Math.min(currentDurationMs, clampMs) : currentDurationMs;
  const isClamped = effectiveDurationMs < currentDurationMs;

  function handleTypeChange(type: TransitionSpec["type"] | "cut") {
    if (type === "cut") {
      setSceneTransition(scene.id, null);
    } else {
      setSceneTransition(scene.id, { type, durationMs: currentDurationMs });
    }
  }

  function handleDurationChange(durationMs: 250 | 500 | 750) {
    if (currentType === "cut") return;
    setSceneTransition(scene.id, { type: currentType as TransitionSpec["type"], durationMs });
  }

  return (
    <div className="border-t-2 border-ink/10 pt-3">
      <div className="label-eyebrow mb-2 text-[10px]">Transition out</div>
      {isLastScene ? (
        <div className="text-[10px] text-ink/50 font-editorial italic">
          Last scene — no outgoing transition.
        </div>
      ) : (
        <>
          <div className="flex gap-1">
            {TRANSITION_TYPES.map((opt) => {
              const isActive = currentType === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => handleTypeChange(opt.value)}
                  className={
                    "flex-1 border-2 px-2 py-1.5 font-mono text-xs uppercase tracking-wide " +
                    (isActive
                      ? "border-ink shadow-[3px_3px_0_var(--gold,#c9a961)] bg-bone text-ink"
                      : "border-ink/30 bg-bone text-ink/70 hover:border-ink/60")
                  }
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          {currentType !== "cut" ? (
            <div className="mt-2">
              <div className="flex gap-1">
                {DURATION_OPTIONS.map((opt) => {
                  const isActive = currentDurationMs === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => handleDurationChange(opt.value)}
                      className={
                        "flex-1 border-2 px-2 py-1 font-mono text-[10px] uppercase tracking-wide " +
                        (isActive
                          ? "border-ink shadow-[3px_3px_0_var(--gold,#c9a961)] bg-bone text-ink"
                          : "border-ink/30 bg-bone text-ink/70 hover:border-ink/60")
                      }
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
              {isClamped ? (
                <div className="mt-1 text-[10px] text-gold-deep font-mono">
                  Clamped to {effectiveDurationMs}ms — adjacent scene too short.
                </div>
              ) : null}
            </div>
          ) : null}

          <div className="mt-1 text-[10px] text-ink/50 font-editorial italic leading-tight">
            {currentType === "cut"
              ? "Instant switch at the scene boundary."
              : currentType === "dissolve"
                ? "Cross-fade between scenes."
                : "Fade through black at the scene boundary."}
          </div>
        </>
      )}
    </div>
  );
}
