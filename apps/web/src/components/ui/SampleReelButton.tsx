// Opens the finished sample reel, so a first-time visitor can see what the
// app makes before setting anything up.

import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { loadSampleReel, SAMPLE_REEL_PATH } from "../../lib/sampleReel.ts";

export function SampleReelButton() {
  const navigate = useNavigate();
  const [state, setState] = useState<"idle" | "loading" | "failed">("idle");
  const [percent, setPercent] = useState(0);

  async function open() {
    setState("loading");
    setPercent(0);
    try {
      await loadSampleReel(setPercent);
      navigate(SAMPLE_REEL_PATH);
    } catch (err) {
      console.error("[sample reel]", err);
      setState("failed");
    }
  }

  return (
    <button
      type="button"
      onClick={open}
      disabled={state === "loading"}
      className="btn-slam bg-gold text-ink disabled:opacity-70"
    >
      {state === "loading"
        ? `Opening the sample… ${percent}%`
        : state === "failed"
          ? "Didn't open. Try again"
          : "▶ See a finished reel"}
    </button>
  );
}
