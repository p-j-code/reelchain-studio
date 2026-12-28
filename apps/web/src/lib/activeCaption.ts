// Which caption is on screen at a given moment. The preview and the video
// export both ask here, so they can't disagree.

/** A caption stays readable for this long after its last word. */
const LINGER_SEC = 2;

interface TimedCaption {
  words: ReadonlyArray<{ startSec: number; endSec: number }>;
}

/** Index of the caption to show at `tSec`, or -1 for none. When one caption is
 *  still lingering as the next begins, the newer one wins. */
export function activeCaptionIndex(
  blocks: ReadonlyArray<TimedCaption>,
  tSec: number,
): number {
  for (let i = blocks.length - 1; i >= 0; i--) {
    const words = blocks[i]?.words ?? [];
    if (words.length === 0) continue;
    const start = words[0].startSec;
    const end = words[words.length - 1].endSec + LINGER_SEC;
    if (tSec >= start && tSec <= end) return i;
  }
  return -1;
}
