// Brand context for Reelchain.
//
// Shape mirrors the original brand file so lifted prompt files
// (prompts.js, imagePrompts.js) work without modification. The fields
// actually consumed downstream are limited to:
//   BRAND.brand.colors.{primary,accent,dark,light}
//   BRAND.brand.taglines (mapped)
//   BRAND.audience.primary
//   BRAND.audience.segments (mapped)
//   BRAND.audience.locations (joined)
//   BRAND.videoFormats (mapped)
//
// In multi-tenant Reelchain this whole object becomes a per-user record
// stored in Mongo; for the lite scaffold it's a static default that
// matches the design system (ink/bone/gold).
//
// Edit this file to set your own brand name, colours and audience.

export const BRAND = {
  brand: {
    name: "Reelchain",
    meaning: "A chain of reels — your content production pipeline.",
    taglines: [
      "The Production OS for Indian Creators",
      "From Idea to Posted, in One Pipeline",
      "Plan. Shoot. Assemble. Repurpose.",
    ],
    colors: {
      // Maps to the design tokens in apps/web/src/styles/tokens.css.
      primary: "#0A0A0A",   // ink
      accent: "#E8B41B",    // gold
      dark: "#0A0A0A",      // ink
      light: "#FAF7F0",     // bone
    },
    values: ["Speed", "Distinctiveness", "Distribution"],
  },

  product: {
    type: "Content Production OS",
    target: "Indian Creators (Hinglish, vertical reels)",
  },

  // Defaults used as system-prompt context for AI calls.
  // Override per user once auth + brand kits land.
  audience: {
    primary: "Indian creators producing vertical short-form video",
    locations: ["India"],
    segments: [
      {
        name: "Solo creator",
        description: "Single operator, ships 4-8 reels per month",
      },
      {
        name: "Founder-creator",
        description: "Founder using personal channel for distribution",
      },
      {
        name: "Niche educator",
        description: "Subject expert in finance, gold, fitness, tech, etc.",
      },
    ],
  },

  videoFormats: [
    {
      name: "Vertical reel",
      ratio: "9:16",
      durationSec: [15, 30, 60, 90],
      platforms: ["Instagram Reels", "YouTube Shorts", "TikTok"],
    },
  ],
};
