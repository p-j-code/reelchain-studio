import { ANIMATION_CANVAS_RENDERERS } from "./apps/web/src/lib/cssAnimationCanvasFallback.ts";
import { renderCaptionsToCanvas } from "./apps/web/src/lib/deterministicExport.ts";
console.log("renderers:", Object.keys(ANIMATION_CANVAS_RENDERERS).length);
console.log("renderCaptionsToCanvas:", typeof renderCaptionsToCanvas);
