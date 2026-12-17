// apps/web/src/steps/assemble/LiveCaptionOverlay.tsx
//
// v0.38-phaseD2 step 2.3 — extracted from AssembleStep.tsx L292–317.
//
// v0.25.26 — Wrapper around CaptionOverlay that subscribes to
// `currentTimeStore` via `useSyncExternalStore`. The wrapper takes
// the static caption props (track, template, theme, iframeRef) and
// provides `currentTimeSec` from the store. PreviewSection uses this
// component instead of CaptionOverlay directly so the rAF-driven
// time updates don't re-render PreviewSection or its ancestors.
//
// Memoized with React.memo so the wrapper itself doesn't re-render
// when the parent re-renders for unrelated reasons (export
// progress, etc.) as long as the static props are referentially
// stable.

import React, { useSyncExternalStore } from "react";
import { CaptionOverlay } from "../../components/ui/CaptionOverlay.tsx";
import { currentTimeStore } from "./currentTimeStore.ts";

export const LiveCaptionOverlay = React.memo(function LiveCaptionOverlay(
  props: Omit<React.ComponentProps<typeof CaptionOverlay>, "currentTimeSec">,
) {
  const currentTimeSec = useSyncExternalStore(
    currentTimeStore.subscribe,
    currentTimeStore.get,
    // SSR: AssembleStep is client-only, but useSyncExternalStore
    // requires the third arg in some TS configurations. Returning 0
    // matches the store's initial value.
    () => 0,
  );
  return <CaptionOverlay {...props} currentTimeSec={currentTimeSec} />;
});
