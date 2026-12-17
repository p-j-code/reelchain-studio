// Phase 10.3 — Consumer Audience Pillars
// See spec §10.3.4.1
//
// Seven consumer-targeted pillar definitions reproduced VERBATIM from
// the canonical Phase 10.3 spec block. The promptBlock strings drive
// AI generation tone — they must not be paraphrased.
//
// These pillars complement the existing CONTENT_PILLARS array in
// src/data/brand.js (which is now jeweler-focused with audience
// tags). The combined set is exposed via src/utils/pillarHelpers.js
// → getAllPillars() / filterByAudience().
//
// Hook references: every entry in `hookTemplateIds` resolves to a
// real id in src/data/hookTemplates.js (the Phase 10.2 corrected set).
// If hook templates are added/renamed in a future phase, audit these
// lists with the verification helper in pillarHelpers.

export const CONSUMER_PILLARS = [
  {
    id: "gold-detective",
    label: "Gold Detective",
    audience: "consumer",
    description: "Spot fake hallmarks, weight tricks, scam patterns. Highest shareability.",
    contentAngles: [
      "BIS hallmark verification at home",
      "Making charges hidden tactics",
      "Weight trick: tara vs net weight",
      "Purity tests: nitric acid, magnet, water displacement",
      "Receipt red flags",
    ],
    tone: "investigative, slightly conspiratorial, protective",
    visualLanguage: "macro shots, magnifying glass, side-by-side comparisons, red circle highlights",
    targetDuration: 30,
    hookTemplateIds: ["curiosity_99_percent", "interrupt_ruko", "promise_outcome", "myth_buster"],
    sampleHooks: [
      "99% logo ko ye nahi pata ki BIS hallmark mein 4 cheezein hoti hain",
      "Iss video ke baad tumhe koi jeweler loot nahi sakta",
    ],
    cta: "Save kar lo. Agli baar shopping pe ye check karna.",
    promptBlock: `You are writing a 30-second Instagram Reel script in Hinglish for Indian
    consumers about jewelry buying scams and verification. Audience: 22-45 year-olds, mostly
    middle-class, mostly first-time gold buyers or parents shopping for weddings. Tone:
    investigative protective elder-brother. Avoid sounding too academic. Include one specific,
    actionable check the viewer can do tomorrow. End with a save-trigger CTA.`,
  },
  {
    id: "shaadi-gold-smart",
    label: "Shaadi Gold Smart",
    audience: "consumer",
    description: "Wedding gold buying decisions. High-intent audience, high LTV.",
    contentAngles: [
      "How much gold is actually needed (regional norms)",
      "Regional design differences: Kolhapuri vs Rajwada vs South temple vs Polki",
      "Budget allocation: necklace vs bangles vs rings",
      "Heirloom vs new — financial trade-offs",
      "Pre-wedding shopping calendar",
    ],
    tone: "warm advisor, like a cousin who works in finance",
    visualLanguage: "wedding-day b-roll, heirloom close-ups, design comparisons, family-sourced photos",
    targetDuration: 45,
    hookTemplateIds: ["specific_situation", "story_open", "binary_choice"],
    sampleHooks: [
      "Shaadi mein gold lene se pehle ye 3 cheezein zaroor check karna",
      "Mere papa ne mujhe ye sikhaya ki gold kabhi raat ko nahi khareedte",
    ],
    cta: "Shaadi planning kar rahe ho? Comment 'shaadi' karo, full guide DM karunga.",
    promptBlock: `You are writing a 45-second Instagram Reel script in Hinglish for Indian
    consumers planning wedding gold purchases. Audience: 25-40 year-olds, often planning their
    own or sibling's wedding, budgets ₹1L-₹15L. Tone: warm advisor, financially-literate cousin.
    Include one specific number (rupees, grams, or percentage) and one regional reference.`,
  },
  {
    id: "gold-vs-everything",
    label: "Gold vs Everything",
    audience: "consumer",
    description: "Personal-finance reels. Gold vs FD, SIP, SGB, ETF, digital gold.",
    contentAngles: [
      "Physical gold vs Sovereign Gold Bonds",
      "Gold ETF vs gold mutual funds",
      "Digital gold platforms: which is safe",
      "10-year return: gold vs Nifty 50 vs FD",
      "Tax treatment of each gold form",
    ],
    tone: "matter-of-fact finance educator, slight skepticism toward sales pitches",
    visualLanguage: "charts, number animations, split-screen comparisons, calculator screens",
    targetDuration: 45,
    hookTemplateIds: ["binary_choice", "stat_drop", "myth_buster"],
    sampleHooks: [
      "₹1 lakh ka SGB ya ₹1 lakh ka physical gold?",
      "Pichhle 1 saal mein gold ka rate 28% badh gaya",
    ],
    cta: "Calculator chahiye? Comment 'calc'.",
    promptBlock: `You are writing a 45-second Instagram Reel in Hinglish for Indian retail
    investors comparing gold investment instruments. Audience: 25-45 year-olds with basic
    financial literacy, often Zerodha/Groww/Paytm Money users. Tone: matter-of-fact, slightly
    skeptical of marketing claims. Always include actual numbers. Always disclose if you are
    simplifying or omitting nuance. End with a specific actionable question.`,
  },
  {
    id: "ai-x-gold",
    label: "AI × Gold",
    audience: "consumer",
    description: "Differentiator pillar. AI-generated designs, virtual try-ons, design intelligence. Natural place to mention your own product.",
    contentAngles: [
      "Generate 100 ring designs with AI in 30 seconds",
      "AI try-on: see designs on your hand",
      "AI weight estimator from photo",
      "AI design from description (Hinglish prompt)",
      "AI vs traditional sketcher: behind the scenes",
    ],
    tone: "playful experimenter, builder energy, slight nerd-pride",
    visualLanguage: "screen recordings with face overlay, before/after splits, prompt-to-output reveals",
    targetDuration: 45,
    hookTemplateIds: ["ai_reveal", "pattern_interrupt_visual", "pov_promise"],
    sampleHooks: [
      "Maine AI se 100 ring designs banwaye. Result dekho.",
      "POV: Tum bolte ho 'gulab ka phool wala bracelet', AI bana ke deta hai.",
    ],
    cta: "Apna design idea comment karo. Main AI se banake reply karunga.",
    promptBlock: `You are writing a 45-second reel in Hinglish about AI-assisted jewelry design.
    Audience: 22-35 year-olds, tech-curious, design-curious, Instagram-aware. Tone: playful
    experimenter, builder energy. Always show the prompt and output. Mention your product only if
    naturally relevant — never as a hard sell. End with a participatory CTA.`,
  },
  {
    id: "karigar-cinema",
    label: "Karigar Cinema",
    audience: "consumer",
    description: "Slow-mo craftsmanship. Universal language. Highest save rate per content type.",
    contentAngles: [
      "Hammer-to-finished-piece transformations",
      "Wax model carving",
      "Polishing close-ups",
      "Stone setting in real-time",
      "60-year-old karigar's hands at work",
    ],
    tone: "minimal commentary, let the craft speak; if narrated, reverent",
    visualLanguage: "shallow depth of field, warm tones, slow-motion 120fps captures, no graphics overlay except subtle captions",
    targetDuration: 30,
    hookTemplateIds: ["pattern_interrupt_visual", "story_open"],
    sampleHooks: [
      "(Hammer striking gold sheet, slow-mo) 30 saal se ye haath ek hi kaam kar rahe hain",
      "Mere dadi ne sikhaya tha — har ladki ke paas ek tola gold hona chahiye",
    ],
    cta: "Tag karo kisi ko jisne abhi tak ye nahi dekha.",
    promptBlock: `You are writing a 30-second reel script in Hinglish for cinematic craftsmanship
    content. Audience: anyone aesthetically inclined, broadly 18-55. Tone: minimal, reverent. Use
    short sentences. Let visuals carry weight. Include one specific human detail (years working,
    family lineage, neighborhood). Avoid corporate language entirely.`,
  },
  {
    id: "rate-reality",
    label: "Rate Reality Check",
    audience: "consumer",
    description: "Daily/weekly gold rate explained in plain language. High repeat-viewer hook.",
    contentAngles: [
      "Why gold went up/down today",
      "Dollar-rupee impact on gold",
      "Festive season demand cycles",
      "Geopolitics → gold price (in 30 seconds)",
      "Local jeweler rate vs MCX rate gap",
    ],
    tone: "newsreader-meets-friend, factual but human",
    visualLanguage: "rate ticker animations, newspaper-style overlays, simple line charts",
    targetDuration: 30,
    hookTemplateIds: ["stat_drop", "interrupt_ruko"],
    sampleHooks: [
      "Aaj gold ka rate ₹{X} pe pohonch gaya. Reason 1 minute mein.",
      "Ruko! Ye dekho — pichhle hafte se gold ₹{Y} sasta hua hai.",
    ],
    cta: "Daily rate updates chahiye? Follow karo.",
    promptBlock: `You are writing a 30-second reel script in Hinglish about today's gold rate
    movement. Audience: anyone watching gold prices, age 25-55. Tone: newsreader-friend.
    Always include actual current rate (will be filled in at runtime). Always provide one cause
    and one consumer implication. End with a follow-trigger CTA.`,
  },
  {
    id: "festival-calendar-consumer",
    label: "Festival Calendar (Consumer)",
    audience: "consumer",
    description: "Festival-specific buying advice for consumers. Distinct from jeweler-side festival content.",
    contentAngles: [
      "Akshaya Tritiya: how much to actually buy",
      "Dhanteras: coin vs ornament debate",
      "Diwali gifting: budget tiers",
      "Karva Chauth: meaningful pieces under ₹X",
      "Wedding season strategic buying",
    ],
    tone: "festive but pragmatic, not preachy about tradition",
    visualLanguage: "warm festival color palette, diya-light tones, traditional + modern juxtaposition",
    targetDuration: 30,
    hookTemplateIds: ["specific_situation", "binary_choice"],
    sampleHooks: [
      "Akshaya Tritiya pe gold lene se pehle ye galti mat karna",
      "₹10,000 ka Dhanteras gold: coin lo ya chain?",
    ],
    cta: "Festival ke liye ready ho? Save karo, family ko bhejo.",
    promptBlock: `You are writing a 30-second reel script in Hinglish for festival-specific gold
    buying advice for consumers. Audience: 25-50 year-olds shopping for the festival in question.
    Tone: festive, pragmatic, not preachy. Always include one budget tier suggestion. Always
    include one "skip this" tip alongside the "do this" tips. End with a family-share CTA.`,
  },
];

/**
 * Lookup helper. Returns the consumer pillar by id, or null. Distinct
 * from getAllPillars() which combines consumer + jeweler pillars; this
 * one is consumer-only.
 */
export function getConsumerPillar(id) {
  if (!id) return null;
  return CONSUMER_PILLARS.find((p) => p.id === id) || null;
}
