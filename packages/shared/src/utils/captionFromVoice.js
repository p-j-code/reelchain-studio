/** Longest caption taken from a scene's spoken line. */
const MAX_CHARS = 60;

/**
 * Shorten a spoken line for use as a caption, without cutting a word in half.
 * @param {string | null | undefined} voice
 * @returns {string}
 */
export function captionFromVoice(voice) {
  const text = (voice ?? "").trim();
  if (text.length <= MAX_CHARS) return text;
  const cut = text.slice(0, MAX_CHARS + 1).lastIndexOf(" ");
  return cut > 0 ? text.slice(0, cut) : text.slice(0, MAX_CHARS);
}
