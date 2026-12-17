// CREATOR_NICHES — generic niche data for any creator vertical.
//
// Inspired by CONSUMER_PILLARS in this same package (which is jewelry-
// specific because the original studio was jewellery-focused). This generic set
// covers the broader audience of creators using Reelchain — food,
// finance, fitness, fashion, tech, education, travel, etc.
//
// Each niche follows the same shape as CONSUMER_PILLARS so existing
// helpers can consume both:
//   - id, label, description
//   - subNiches: 3-5 specific sub-categories within the niche
//   - audienceDefault: typical audience description
//   - toneDefault: typical creator voice for this niche
//   - promptBlock: VERBATIM tone-setter for AI prompts. The Q&A wizard
//     uses this as the foundation, then layers user-specific overrides
//     (custom audience note, custom tone note, language preference) on top.
//
// CONTRIBUTION GUIDE: when adding a new niche, write the promptBlock as
// a 3-5 sentence paragraph that an AI would read and immediately
// "become" the right kind of creator. Match the style of existing entries.

export const CREATOR_NICHES = [
  {
    id: "jewelry",
    label: "Jewelry & Gold",
    description: "Buying tips, hallmarking, design, investment, craftsmanship.",
    subNiches: [
      { id: "buying-tips", label: "Buying tips & scams" },
      { id: "wedding", label: "Wedding shopping" },
      { id: "investment", label: "Gold as investment" },
      { id: "craftsmanship", label: "Craft & artisans" },
      { id: "design", label: "Design trends" },
    ],
    audienceDefault: "Indian buyers 22-45, mostly first-time or wedding shoppers",
    toneDefault: "investigative, protective, trust-first",
    promptBlock: `You are researching for an Indian content creator who makes short-form
    videos about jewelry, gold, and precious metals. Audience: 22-45 year-olds, mostly
    middle-class, mostly first-time buyers or wedding shoppers. They value trust and
    actionable information. Avoid generic advice — every claim should have a specific
    number, brand, or check the viewer can do tomorrow.`,
  },
  {
    id: "food",
    label: "Food & Cooking",
    description: "Recipes, restaurant reviews, food science, regional cuisine.",
    subNiches: [
      { id: "home-recipes", label: "Home recipes" },
      { id: "restaurant-reviews", label: "Restaurant reviews" },
      { id: "regional-cuisine", label: "Regional cuisine" },
      { id: "food-science", label: "Food science / hacks" },
      { id: "street-food", label: "Street food" },
    ],
    audienceDefault: "Urban Indian foodies 18-40, home cooks and eaters",
    toneDefault: "warm, sensory, specific",
    promptBlock: `You are researching for a food content creator. Audience: urban Indian
    18-40 year-olds, home cooks and casual diners who follow food creators on Instagram.
    They want sensory detail (texture, smell, technique) and specifics (exact temperatures,
    brands, prices). Avoid Buzzfeed-style listicles — go deeper on fewer points.`,
  },
  {
    id: "finance",
    label: "Personal Finance & Investing",
    description: "Stocks, mutual funds, F&O, crypto, tax, insurance, real estate.",
    subNiches: [
      { id: "stocks", label: "Stocks & equity" },
      { id: "mutual-funds", label: "Mutual funds & ETFs" },
      { id: "fno", label: "F&O / derivatives" },
      { id: "tax", label: "Tax & insurance" },
      { id: "crypto", label: "Crypto" },
      { id: "real-estate", label: "Real estate" },
    ],
    audienceDefault: "25-45, basic financial literacy, Zerodha/Groww/Paytm Money users",
    toneDefault: "matter-of-fact, skeptical of marketing, numbers-first",
    promptBlock: `You are researching for a personal finance content creator in India.
    Audience: 25-45 year-olds with basic financial literacy, often Zerodha, Groww, or Paytm
    Money users. They are skeptical of finfluencer hype and want actual numbers, dates,
    and citations. Always note when a claim is simplified or when nuance is being omitted.
    Compliance: never give specific buy/sell calls; frame as education.`,
  },
  {
    id: "fitness",
    label: "Fitness & Wellness",
    description: "Workouts, nutrition, mental health, sleep, longevity.",
    subNiches: [
      { id: "strength", label: "Strength training" },
      { id: "weight-loss", label: "Weight loss" },
      { id: "nutrition", label: "Nutrition & diet" },
      { id: "mental-health", label: "Mental health" },
      { id: "yoga", label: "Yoga & mobility" },
    ],
    audienceDefault: "20-40, intermediate fitness level, mostly urban",
    toneDefault: "encouraging but evidence-based, no shouting",
    promptBlock: `You are researching for a fitness and wellness creator. Audience: 20-40
    year-olds with intermediate fitness experience — they've tried programs, know basic
    exercises, want to go deeper. Cite specific studies or coaches when making strong
    claims. Avoid bro-science. Acknowledge individual variation. Do not encourage extreme
    cutting or unsustainable practices.`,
  },
  {
    id: "fashion",
    label: "Fashion & Style",
    description: "Outfits, trends, sustainable fashion, body-type styling.",
    subNiches: [
      { id: "outfits", label: "Daily outfits / OOTD" },
      { id: "trends", label: "Trend analysis" },
      { id: "body-styling", label: "Body-type styling" },
      { id: "sustainable", label: "Sustainable fashion" },
      { id: "thrift", label: "Thrift & vintage" },
    ],
    audienceDefault: "Indian 18-35, style-curious, mid-budget",
    toneDefault: "playful, opinionated, inclusive",
    promptBlock: `You are researching for a fashion and style creator in India. Audience:
    18-35 year-olds, style-curious, with mid-range budgets. They want specific outfit ideas
    they can replicate from local Indian brands (Zara, H&M, FabIndia, local boutiques).
    Avoid pure trend-chasing — explain WHY something works. Be inclusive on body types
    and price points.`,
  },
  {
    id: "tech",
    label: "Tech & Gadgets",
    description: "Phone reviews, software tips, AI tools, productivity.",
    subNiches: [
      { id: "phone-reviews", label: "Phone & gadget reviews" },
      { id: "ai-tools", label: "AI tools & workflows" },
      { id: "software-tips", label: "Software & app tips" },
      { id: "productivity", label: "Productivity systems" },
      { id: "coding", label: "Coding & dev" },
    ],
    audienceDefault: "20-40, tech-curious, English-comfortable",
    toneDefault: "energetic, specific, demo-driven",
    promptBlock: `You are researching for a tech content creator. Audience: 20-40 year-olds,
    tech-curious, comfortable in English. They want demos, not just descriptions. Always
    include the exact app/tool name, version, and where to get it. Cite real benchmarks or
    speed comparisons where claims are made. Acknowledge when something is hype vs genuinely
    new.`,
  },
  {
    id: "education",
    label: "Education & Learning",
    description: "Exam prep, language learning, study techniques, career guidance.",
    subNiches: [
      { id: "exam-prep", label: "Exam prep (UPSC/JEE/NEET/CAT)" },
      { id: "language", label: "Language learning" },
      { id: "study-techniques", label: "Study techniques" },
      { id: "career-guidance", label: "Career guidance" },
      { id: "kids-education", label: "Kids' education" },
    ],
    audienceDefault: "Students 16-25 + parents, all-India, mixed language preference",
    toneDefault: "patient, structured, evidence-based",
    promptBlock: `You are researching for an education content creator in India. Audience:
    students aged 16-25 (and their parents who watch with them) preparing for competitive
    exams or skill-building. They want structured frameworks, specific resources (book
    names, free apps, YouTube channels), and realistic timelines. Avoid motivational fluff —
    they have heard it. Acknowledge the tradeoffs of any approach.`,
  },
  {
    id: "travel",
    label: "Travel & Adventure",
    description: "Destinations, budget travel, hidden gems, trekking, food trails.",
    subNiches: [
      { id: "destinations", label: "Destinations & itineraries" },
      { id: "budget-travel", label: "Budget travel hacks" },
      { id: "trekking", label: "Trekking & adventure" },
      { id: "solo-travel", label: "Solo travel" },
      { id: "weekend-getaways", label: "Weekend getaways" },
    ],
    audienceDefault: "20-40 Indian travelers, ₹5K-₹50K trip budgets",
    toneDefault: "vivid, practical, story-driven",
    promptBlock: `You are researching for a travel content creator. Audience: 20-40 year-old
    Indian travelers with ₹5,000-₹50,000 trip budgets. They want specific hotel/hostel names,
    actual costs in rupees, transport options with timings, and one personal-story moment per
    place. Avoid generic "must-visit" lists — go deep on fewer places with real prices and
    booking links where possible.`,
  },
  {
    id: "beauty",
    label: "Beauty & Skincare",
    description: "Routines, ingredient science, makeup tutorials, hair care.",
    subNiches: [
      { id: "skincare", label: "Skincare routines" },
      { id: "makeup", label: "Makeup tutorials" },
      { id: "ingredient-science", label: "Ingredient science" },
      { id: "hair-care", label: "Hair care" },
      { id: "men-grooming", label: "Men's grooming" },
    ],
    audienceDefault: "Indian 18-35, mid-range budget, ingredient-curious",
    toneDefault: "warm, science-friendly, no fearmongering",
    promptBlock: `You are researching for a beauty and skincare creator in India. Audience:
    18-35 year-olds with mid-range budgets, increasingly ingredient-aware (they know what
    niacinamide and retinol are). Cite the actual ingredient percentages in products. Avoid
    fearmongering about "chemicals." Note when a routine works for one skin type but not
    others. Mention Indian brands alongside international ones.`,
  },
  {
    id: "lifestyle",
    label: "Lifestyle & Vlogs",
    description: "Daily routines, home tours, slice-of-life, aesthetic content.",
    subNiches: [
      { id: "daily-routine", label: "Daily routines" },
      { id: "home-tours", label: "Home tours" },
      { id: "morning-night", label: "Morning / night routines" },
      { id: "minimalism", label: "Minimalism" },
      { id: "diy", label: "DIY & home hacks" },
    ],
    audienceDefault: "20-35, urban India, aspirational + relatable mix",
    toneDefault: "warm, slow-paced, sensory",
    promptBlock: `You are researching for a lifestyle and vlog creator. Audience: 20-35
    year-olds in urban India who want both aspiration AND relatability — they like seeing
    nice spaces but get turned off by perfection. Specific routines, exact products in
    use, real time-of-day, real costs. Avoid the Pinterest "live, laugh, love" tone — be
    specific and slightly imperfect.`,
  },
  {
    id: "parenting",
    label: "Parenting & Family",
    description: "New parent tips, child development, school choices, family activities.",
    subNiches: [
      { id: "new-parent", label: "New parent tips" },
      { id: "child-development", label: "Child development" },
      { id: "school-choices", label: "School & education choices" },
      { id: "activities", label: "Activities & games" },
      { id: "discipline", label: "Discipline & behavior" },
    ],
    audienceDefault: "Indian parents 28-45, urban, both partners often working",
    toneDefault: "non-judgmental, practical, evidence-based",
    promptBlock: `You are researching for a parenting content creator in India. Audience:
    parents aged 28-45, mostly urban dual-income households. They are exhausted and skeptical
    of perfect-parent content. Cite developmental psychology research (Berkeley, Harvard,
    AAP) when making claims. Acknowledge cultural differences (joint family, househelp,
    school pressure). Never shame parents for working or screen-time decisions.`,
  },
  {
    id: "business",
    label: "Business & Entrepreneurship",
    description: "Startup advice, marketing, sales, freelancing, side hustles.",
    subNiches: [
      { id: "startup", label: "Startup advice" },
      { id: "marketing", label: "Marketing & growth" },
      { id: "sales", label: "Sales & negotiation" },
      { id: "freelancing", label: "Freelancing" },
      { id: "side-hustles", label: "Side hustles" },
    ],
    audienceDefault: "25-40, founders / wantrepreneurs / freelancers in India",
    toneDefault: "direct, contrarian when warranted, numbers-first",
    promptBlock: `You are researching for a business content creator. Audience: 25-40
    year-old founders, freelancers, and aspiring entrepreneurs in India. They have read
    a lot of generic startup advice. They want specifics — actual GMV numbers, real CAC,
    real conversation excerpts from sales calls. Cite real Indian companies (D2C brands,
    SaaS, agency case studies) by name. Avoid Silicon Valley-isms that don't translate.`,
  },
  {
    id: "comedy",
    label: "Comedy & Entertainment",
    description: "Sketches, observational humor, parodies, reaction content.",
    subNiches: [
      { id: "observational", label: "Observational humor" },
      { id: "sketches", label: "Sketches & skits" },
      { id: "parody", label: "Parody / mimicry" },
      { id: "reactions", label: "Reactions" },
      { id: "stand-up-clips", label: "Stand-up clips" },
    ],
    audienceDefault: "16-35, young Indian audience, broad",
    toneDefault: "punchy, observational, irreverent",
    promptBlock: `You are researching for a comedy content creator. Audience: 16-35 young
    Indian audience consuming Reels and Shorts at high velocity. The hook must land in the
    first 1.5 seconds or the swipe is gone. Specific cultural references work better than
    abstract jokes. Avoid punching down — class, region, gender, body. Punching up at power
    is fine. Always include a specific scenario, not a general observation.`,
  },
  {
    id: "music-dance",
    label: "Music & Dance",
    description: "Covers, choreography, music theory, dance tutorials.",
    subNiches: [
      { id: "covers", label: "Covers" },
      { id: "choreography", label: "Choreography" },
      { id: "music-theory", label: "Music theory / production" },
      { id: "dance-tutorials", label: "Dance tutorials" },
      { id: "instrument-lessons", label: "Instrument lessons" },
    ],
    audienceDefault: "14-30, music/dance enthusiasts, broad India",
    toneDefault: "passionate, technically precise, demo-first",
    promptBlock: `You are researching for a music or dance content creator. Audience: 14-30
    year-old music and dance enthusiasts. They want technical precision (which scale, which
    BPM, which step name) AND emotional context (why this part hits). Always show, don't
    tell — demos beat explanations. Cite the original artists / choreographers when teaching
    something they created.`,
  },
  {
    id: "gaming",
    label: "Gaming & Esports",
    description: "Gameplay highlights, tutorials, reviews, esports analysis.",
    subNiches: [
      { id: "gameplay", label: "Gameplay highlights" },
      { id: "tutorials", label: "Tips & tutorials" },
      { id: "reviews", label: "Game reviews" },
      { id: "esports", label: "Esports analysis" },
      { id: "mobile-gaming", label: "Mobile gaming" },
    ],
    audienceDefault: "14-28, gamers, mostly mobile + PC in India",
    toneDefault: "high-energy, specific, gear-aware",
    promptBlock: `You are researching for a gaming content creator. Audience: 14-28 year-old
    gamers in India, mostly mobile and PC. They know specs, terminology, and meta. Specifics
    matter — exact loadouts, exact settings, exact key binds. Cite patch versions when
    claims depend on them. Be honest about what's fun vs what's competitively optimal —
    they're often different things.`,
  },
  {
    id: "other",
    label: "Other / Custom",
    description: "Anything not in the list above. You'll describe your niche in the next step.",
    subNiches: [
      { id: "other", label: "Custom niche" },
    ],
    audienceDefault: "",
    toneDefault: "",
    promptBlock: `You are researching for a content creator. The creator will provide
    specific niche, audience, and tone notes — incorporate those carefully into your
    research. Stay grounded in actual sources and avoid generic advice. Always cite where
    a claim comes from when possible.`,
  },
];

// ── Helpers ─────────────────────────────────────────────────────

export function getNicheById(id) {
  return CREATOR_NICHES.find((n) => n.id === id) || null;
}

export function getSubNicheById(nicheId, subId) {
  const n = getNicheById(nicheId);
  if (!n) return null;
  return n.subNiches.find((s) => s.id === subId) || null;
}

// ── Static option lists for the Q&A wizard ──────────────────────

export const GOAL_OPTIONS = [
  { id: "educate", label: "Educate", hint: "teach something useful" },
  { id: "entertain", label: "Entertain", hint: "make people laugh / feel" },
  { id: "sell", label: "Sell / promote", hint: "drive product or service" },
  { id: "authority", label: "Build authority", hint: "establish expertise" },
  { id: "traffic", label: "Drive traffic", hint: "send to a link / channel" },
];

export const VOICE_OPTIONS = [
  { id: "professional", label: "Professional", hint: "polished, authoritative" },
  { id: "casual", label: "Casual", hint: "conversational, friendly" },
  { id: "playful", label: "Playful", hint: "lighthearted, witty" },
  { id: "educational", label: "Educational", hint: "patient, structured" },
  { id: "contrarian", label: "Contrarian", hint: "challenge consensus" },
  { id: "warm", label: "Warm", hint: "empathetic, personal" },
];

export const LANGUAGE_OPTIONS = [
  { id: "english", label: "English", hint: "for global / urban Indian" },
  { id: "hinglish", label: "Hinglish", hint: "Hindi + English mix" },
  { id: "hindi", label: "Hindi", hint: "pure Hindi" },
  { id: "marathi", label: "Marathi" },
  { id: "tamil", label: "Tamil" },
  { id: "telugu", label: "Telugu" },
  { id: "bengali", label: "Bengali" },
  { id: "kannada", label: "Kannada" },
  { id: "other-language", label: "Other regional" },
];

export const PLATFORM_OPTIONS = [
  { id: "instagram", label: "Instagram Reels" },
  { id: "youtube", label: "YouTube Shorts" },
  { id: "linkedin", label: "LinkedIn" },
  { id: "tiktok", label: "TikTok" },
];
