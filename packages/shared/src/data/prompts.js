import { BRAND } from "./brand.js";

// ============================================================================
// CONTENT PILLARS - Non-Promotional Content Categories
// ============================================================================

export const CONTENT_PILLARS = {
  goldGyan: {
    id: "gold-gyan",
    name: "Gold Gyan",
    tagline: "Pehle Jaano, Phir Kharido",
    description:
      "Consumer education content jewelers can share with their customers",
    icon: "📚",
    color: "#D4AF37",
    cta: "Gold Gyan by YourBrand",
    topics: [
      "BIS Hallmark verification",
      "22K vs 24K Gold differences",
      "Making charges explained",
      "Gold rate calculation",
      "Old gold exchange tips",
      "Diamond 4Cs explained",
      "Gold coins vs jewelry investment",
      "Kundan vs Polki vs Jadau",
      "Lab grown diamonds explained",
      "Digital gold vs Physical gold",
      "Gold purity guide",
      "Gold care & storage tips",
      "Red flags when buying gold",
      "Wedding gold checklist",
    ],
    formats: [
      "Educational Video",
      "Infographic",
      "Carousel",
      "Explainer Reel",
      "Myth vs Fact",
    ],
  },

  jewelerInsights: {
    id: "jeweler-insights",
    name: "Jeweler Insights",
    tagline: "Business Wisdom for Smart Jewelers",
    description:
      "Business strategy & retail operations for jewelry store owners",
    icon: "💼",
    color: "#004643",
    cta: "Jeweler Insights by YourBrand",
    topics: [
      "KPIs every jeweler should track",
      "Consultative selling training",
      "Inventory management strategies",
      "Customer retention tactics",
      "Pricing strategies beyond cost-plus",
      "Visual merchandising psychology",
      "Competing with Tanishq/CaratLane",
      "Gold saving schemes profitability",
      "EMI offerings pros & cons",
      "Tier 2/3 city expansion",
      "Staff training best practices",
      "Multi-branch management",
      "Wedding season preparation",
      "Generational business transfer",
    ],
    formats: [
      "Interview/Podcast",
      "Tips Video",
      "Case Study",
      "Strategy Guide",
      "Listicle",
    ],
  },

  marketPulse: {
    id: "market-pulse",
    name: "Market Pulse",
    tagline: "Your Daily Gold Intelligence",
    description: "Gold prices, industry trends & economic updates",
    icon: "📈",
    color: "#F59E0B",
    cta: "Market Pulse by YourBrand",
    topics: [
      "Daily gold rate update",
      "Weekly price analysis",
      "Monthly market report",
      "Global factors affecting gold",
      "GST & tax updates",
      "Import duty changes",
      "RBI policy impacts",
      "BIS hallmarking updates",
      "Consumer spending trends",
      "Regional market differences",
      "Festive season forecasts",
      "Economic indicators",
    ],
    formats: [
      "Daily Update",
      "Weekly Analysis",
      "Monthly Report",
      "Breaking News",
      "Forecast",
    ],
    cta: 'YourBrand as trusted source - "Stay updated with YourBrand"',
  },

  karigarStories: {
    id: "karigar-stories",
    name: "Karigar Stories",
    tagline: "Haath Ki Karigari",
    description: "Celebrating artisans & Indian jewelry craftsmanship",
    icon: "🎨",
    color: "#8B5CF6",
    cta: "Karigar Stories by YourBrand",
    topics: [
      "Master craftsmen profiles",
      "Traditional techniques",
      "Regional craft spotlights",
      "Dying arts preservation",
      "Multi-generational karigar families",
      "Behind the making charge",
      "Jadau craftsmanship",
      "Kundan art",
      "Meenakari work",
      "Temple jewelry tradition",
      "Filigree techniques",
      "Thewa work (Rajasthan)",
      "Kerala temple jewelry",
      "Bengal filigree",
      "Hyderabad pearls",
    ],
    formats: [
      "Documentary",
      "Profile Video",
      "Process Video",
      "Photo Essay",
      "Interview",
    ],
    cta: "Emotional brand association - YourBrand respects tradition",
  },

  festivalCalendar: {
    id: "festival-calendar",
    name: "Festival Calendar",
    tagline: "Celebrate with Gold",
    description: "Occasion-based content & seasonal buying guides",
    icon: "🎉",
    color: "#EC4899",
    cta: "Festival Guide by YourBrand",
    topics: [
      "Akshaya Tritiya guide",
      "Dhanteras shopping tips",
      "Diwali gifting ideas",
      "Karva Chauth trends",
      "Navratri jewelry",
      "Onam traditions",
      "Pongal jewelry",
      "Eid & gold",
      "Wedding season prep",
      "Bridal jewelry checklist",
      "Engagement ring guide",
      "Baby naming ceremony gold",
      "Anniversary gifts by year",
      "First salary gold tradition",
    ],
    formats: [
      "Buying Guide",
      "Trend Report",
      "Checklist",
      "Regional Spotlight",
      "Budget Planner",
    ],
  },

  techTuesdays: {
    id: "tech-tuesdays",
    name: "Tech Tuesdays",
    tagline: "Digital Tools for Traditional Business",
    description: "Digital transformation tips for traditional jewelers",
    icon: "💻",
    color: "#3B82F6",
    cta: "Tech Tuesdays by YourBrand",
    topics: [
      "WhatsApp Business setup",
      "Instagram for jewelers",
      "Google My Business optimization",
      "UPI & digital payments",
      "Product photography tips",
      "AR try-on technology",
      "QR codes & blockchain",
      "E-commerce basics",
      "AI in jewelry industry",
      "Excel to digital transition",
      "Customer database building",
      "Online presence audit",
      "Website vs app decision",
      "Social media strategy",
    ],
    formats: [
      "How-To Tutorial",
      "Tool Review",
      "Trend Explainer",
      "Step-by-Step Guide",
      "Comparison",
    ],
  },

  promotional: {
    id: "promotional",
    name: "Promotional",
    tagline: "YourBrand Feature Showcase",
    description: "Direct product promotion with pain point → solution flow",
    icon: "📢",
    color: "#EF4444",
    cta: "Download YourBrand / Book Demo",
    topics: [],
    formats: [
      "Problem-Solution",
      "Feature Demo",
      "Before-After",
      "Testimonial",
    ],
  },
};

// Helper: Get pillar by ID (handles both 'gold-gyan' and 'goldGyan' formats)
export const getPillarById = (pillarId) => {
  if (!pillarId) return CONTENT_PILLARS.goldGyan;

  // Direct key match (camelCase)
  if (CONTENT_PILLARS[pillarId]) return CONTENT_PILLARS[pillarId];

  // Search by id property (kebab-case)
  const found = Object.values(CONTENT_PILLARS).find((p) => p.id === pillarId);
  return found || CONTENT_PILLARS.goldGyan;
};

// ============================================================================
// HINGLISH GUIDELINES - Consistent across all prompts
// ============================================================================

const HINGLISH_GUIDE = `
## HINGLISH GUIDELINES (MANDATORY)

Write in Hinglish - natural Hindi-English mix using Roman script only.

**GOOD Hinglish (Use this style):**
- "Kya aap jaante hain ki baais carat gold actually ikyanave point chhah percent pure hota hai?"
- "Making charges samajhna bahut zaroori hai..."
- "Aaj main aapko bataunga ki gold rate kaise calculate hota hai"
- "Simple hai, dekho - pehle weight check karo..."
- "Yeh tip yaad rakhna - hallmark zaroor check karo"

**BAD Hinglish (Avoid):**
- "आप जानते हैं कि..." (NO Devanagari - use Roman script only)
- "Kripya janiye ki..." (Too formal/textbook Hindi)
- "This is very accha..." (Awkward forced mixing)
- "Gold ka matlab hota hai sona..." (Unnecessary translations)
- "Respected viewers..." (Too formal English)

**KEY RULES:**
1. If a Hindi speaker would naturally say it that way, use it
2. If it sounds like a translation, use English instead
3. Technical terms (hallmark, BIS, carat) stay in English
4. Emotional words (dil, pyaar, vishwas) work great in Hindi
5. Numbers and amounts MUST be spoken as Hindi words in voiceover (see HINDI NUMBERS rule below)

---

## 🔢 HINDI NUMBERS IN VOICEOVER — MANDATORY RULE

**THE RULE:** All numbers in \`audioSync\` / voiceover MUST be spoken as Hindi words.
Digits (34, ₹50,000) are for screen text overlays only. The voice speaks Hindi.

Why? Because a TTS voice reading "fifty thousand" sounds robotic in Hinglish.
"Pachaas hazaar rupaye" sounds like a real Indian person talking.

### Quick Reference Table

| On Screen (textOverlay) | In Voiceover (audioSync) |
|-------------------------|--------------------------|
| 2026 | do hazaar chhabbees |
| 2025 | do hazaar pachchees |
| ₹50,000 | pachaas hazaar rupaye |
| ₹1,00,000 | ek lakh rupaye |
| ₹2,50,000 | dhai lakh rupaye |
| ₹10,00,000 | das lakh rupaye |
| ₹1 Crore | ek crore rupaye |
| 22K | baais carat |
| 18K | atharah carat |
| 24K | chaubees carat |
| 91.6% | ikyanave point chhah percent |
| 73% | trihattar percent |
| 10g | das gram |
| 3 items | teen cheezein |
| 5 steps | paanch steps |
| 3rd | teesra |
| 1st | pehla |

### Examples in Context

❌ BAD audioSync: "Making charges 22K gold pe 15% hote hain... 2026 mein ₹50,000 ho gaye"
✅ GOOD audioSync: "Making charges baais carat gold pe pandrah percent hote hain... do hazaar chhabbees mein pachaas hazaar rupaye ho gaye"

❌ BAD audioSync: "73% jewelers yeh galti karte hain"
✅ GOOD audioSync: "Trihattar percent jewelers yeh galti karte hain"

### Special Cases
- **BIS / GST / KYC / UPI**: Abbreviations — keep as-is, NOT converted
- **Carat**: "22K" → "baais carat" in voice (NEVER "twenty two K")
- **Lakh/Crore**: Always use Indian units, never "hundred thousand"
- **Decimals**: "91.6%" → "ikyanave point chhah percent"
- **Years**: Spell out fully — "do hazaar chhabbees" (NEVER "twenty twenty-six")
- **textOverlay field**: Keep digits — "₹50,000", "22K", "2026" — viewers READ these
- **audioSync field**: Always Hindi words — viewers HEAR these
`

// ============================================================================
// VIRAL HOOK FORMULAS - Proven patterns for scroll-stopping content
// ============================================================================

const VIRAL_HOOK_FORMULAS = `
## 🎣 VIRAL HOOK FORMULA LIBRARY — MANDATORY: Use one of these patterns

The hook is the MOST critical element. 90% of viewers decide in the first 2 seconds.
A weak hook = wasted content. Every idea MUST have a hook that would stop someone mid-scroll.

---

### Pattern 1: THE SHOCKING STAT
Template: "[X]% jewelers [surprising negative truth they don't know about themselves]"
Template: "[Common behaviour] is silently costing you ₹[specific amount] every [period]"
✅ "73% jewelers guestimate their making charges — and lose ₹30,000+ every month"
✅ "Making charges calculate karna bhool gaye? Yeh galti ₹2 lakh/year ka fark karti hai"

### Pattern 2: THE MYTH BUSTER
Template: "Sab log kehte hain [popular belief] — yeh 100% galat hai"
Template: "[Common advice] — jo actually aapko poor bana raha hai"
✅ "22K gold best investment hai? Yeh ek myth hai. Main aaj proof dunga."
✅ "Sasta dikhna customers ko attract karta hai — yeh sabse bada jhooth hai"

### Pattern 3: THE FORBIDDEN KNOWLEDGE
Template: "Jo cheez [authority figure] aapko kabhi nahi batayega..."
Template: "Industry ka dirty secret jo sirf [insiders] jaante hain:"
✅ "Jo cheez jeweler aapko kabhi nahi batayega — making charges ke baare mein"
✅ "BIS hallmark ke baare mein woh fact jo government promote nahi karti"

### Pattern 4: THE DIRECT CHALLENGE
Template: "[Specific question testing their knowledge] — nahi pata? Toh yeh dekho."
Template: "5 second mein bata sakte ho [thing they should definitely know]?"
✅ "Aaj tumhare store mein exact kitna gold hai? 10 second mein bata sakte ho?"
✅ "Agar kal GST inspector aaye, sab records ready hain? Sachchi batao."

### Pattern 5: THE RELATABLE PAIN MOMENT
Template: "Kabhi aisa hua — [specific frustrating scenario most jewelers face]?"
Template: "[Painful specific situation] — aur kuch nahi kar paate?"
✅ "Kabhi customer ne bola 'wahi design saste mein mila' aur aap jawab nahi de paaye?"
✅ "Din ke baad register dekha — 3 orders miss ho gaye. Yeh feel kisi ko nahi chahiye."

### Pattern 6: THE COUNTERINTUITIVE TRUTH
Template: "Jitna [thing they're doing more of], utna [opposite of what they expect]"
Template: "[Logical-seeming action] band karo — yeh actually [bad outcome] deta hai"
✅ "Jitna zyada discount doge, utne zyada premium customers kho doge — explain karta hoon"
✅ "Inventory badhana stop karo — jab tak yeh ek cheez fix nahi hoti"

### Pattern 7: THE EMOTIONAL STORY OPENER
Template: "[Relatable character] ne [specific mistake] ki — [dramatic consequence]"
Template: "Ek [role] ki kahani — jo [common fear] se guzre"
✅ "Ek jeweler — 3rd generation family business — 2 saal mein sab kuch gaya. Kaise?"
✅ "Meri dadi ne ek jeweler par trust kiya bina hallmark dekhe — woh din aaj tak yaad hai"

### Pattern 8: THE NUMBERED REVELATION
Template: "[N] signs ki [bad thing is happening to them right now]"
Template: "[N] cheezein jo [desired result] mein double kar sakti hain — #[N] shocking hai"
✅ "3 signs ki aapka jeweler aapko loot raha hai — #2 aap kabhi nahi sochte"
✅ "5 mistakes jo har traditional jeweler karta hai — aur #4 sabse dangerous hai"

---

**HOOK QUALITY TEST (Apply before finalising):**
☐ First 5 words alone create curiosity — would someone pause scrolling?
☐ Contains a specific number, amount, or name (not vague "bahut" or "kaafi")
☐ Speaks DIRECTLY to the target person — they feel "yeh mere baare mein hai"
☐ Creates either Fear (loss/mistake), Curiosity (secret/unknown), or Desire (outcome)
☐ Could be forwarded standalone on WhatsApp — makes sense without context
☐ Under 15 words — punchy, not a paragraph

⚠️ REJECT any hook that:
- Starts with "Aaj hum seekhenge..." or "In this video..."
- Is generic ("Gold ke baare mein jaante hain?")
- Has no specific detail (numbers, names, scenarios)
- Sounds like a school textbook
`;

// ============================================================================
// ANTI-REPETITION BLOCK BUILDER - Injects history into prompts
// ============================================================================

export const buildAvoidBlock = (usedHistory) => {
  if (!usedHistory) return '';
  const { topics = [], hooks = [], projectCount = 0 } = usedHistory;
  if (topics.length === 0 && hooks.length === 0) return '';

  return `
═══════════════════════════════════════════════════════════════
🚫 PREVIOUSLY CREATED CONTENT — DO NOT REPEAT THESE
(Scanned from your last ${projectCount} project${projectCount !== 1 ? 's' : ''})
═══════════════════════════════════════════════════════════════

The following ideas, titles, and hooks have ALREADY been generated.
Your job is to find FRESH angles, unexplored sub-topics, and different hooks.

${topics.length > 0 ? `**Previously Used Topics / Titles:**\n${topics.map(t => `  ✗ ${t}`).join('\n')}` : ''}

${hooks.length > 0 ? `\n**Previously Used Hook Lines:**\n${hooks.map(h => `  ✗ "${h}"`).join('\n')}` : ''}

⚠️ CRITICAL RULES:
1. Do NOT generate any idea similar in topic to those above
2. Do NOT reuse any of the above hook lines (even paraphrased)
3. If a topic above was "Making Charges Explained", explore a DIFFERENT
   sub-angle (e.g., "Psychology of Making Charges" or "Regional Differences")
4. Freshness > Familiarity — surprise the user with unexplored territory
═══════════════════════════════════════════════════════════════

`;
};



export const getContextBlock = () => `=== BRAND CONTEXT ===

COMPANY: ${BRAND.brand.name}
MEANING: 'Ash' (precious/value) + 'mero' (belonging/ownership)
TYPE: B2B SaaS Jewelry Management System for Indian Jewelers
YEAR: 2026

TAGLINES:
${BRAND.brand.taglines.map((t) => `- "${t}"`).join("\n")}

BRAND COLORS:
- Primary: ${BRAND.brand.colors.primary} (Cyprus Green/Teal)
- Accent: ${BRAND.brand.colors.accent} (Gold)
- Dark BG: ${BRAND.brand.colors.dark}
- Light Text: ${BRAND.brand.colors.light}

CONTENT PHILOSOPHY:
- Value-first: Educate and help before selling
- Hinglish: Natural Hindi-English mix for authenticity
- Shareable: Content jewelers want to forward to customers
- Authoritative: Position YourBrand as industry thought leader

TARGET AUDIENCE:
- Primary: ${BRAND.audience.primary}
- Segments: ${BRAND.audience.segments.map((s) => s.name).join(", ")}
- Locations: ${BRAND.audience.locations.join(", ")}

=== END CONTEXT ===`;

// ============================================================================
// RESEARCH PROMPT - Before Ideation
// ============================================================================

export const getResearchPrompt = (pillar, options = {}, usedHistory = null) => {
  const pillarInfo = getPillarById(pillar);
  const { topics = [], promotionStrategy = "none", features = [] } = options;

  const avoidBlock = buildAvoidBlock(usedHistory);

  const audienceType =
    {
      "gold-gyan": "consumers looking to buy gold/jewelry",
      "jeweler-insights": "jewelry store owners running their business",
      "market-pulse": "jewelers tracking gold prices and market trends",
      "karigar-stories": "people interested in jewelry craftsmanship",
      "festival-calendar": "customers planning purchases for occasions",
      "tech-tuesdays": "traditional jewelers wanting to go digital",
    }[pillarInfo.id] || "jewelers looking for software solutions";

  return `${avoidBlock}# CONTENT RESEARCH ASSISTANT

## YOUR ROLE
You are a content strategist specializing in the Indian jewelry industry. Conduct comprehensive research to inform content creation for the "${
    pillarInfo.name
  }" content pillar.

---

## BRAND CONTEXT
${getContextBlock()}

---

## RESEARCH PARAMETERS

| Parameter | Value |
|-----------|-------|
| Content Pillar | ${pillarInfo.name} |
| Pillar Tagline | "${pillarInfo.tagline}" |
| Description | ${pillarInfo.description} |
| Promotion Strategy | ${
    promotionStrategy === "none"
      ? "Pure Value (no product mentions)"
      : promotionStrategy === "soft"
      ? "Soft Mention (value-first, subtle feature at end)"
      : "Direct Promotion (problem → solution → CTA)"
  } |
| Target Audience | ${audienceType} |

${
  topics.length > 0
    ? `**Specific Topics to Explore:**\n${topics
        .map((t) => `- ${t}`)
        .join("\n")}`
    : ""
}

${
  features.length > 0 && promotionStrategy !== "none"
    ? `**Features Available to Mention:**\n${features
        .map((f) => `- ${f}`)
        .join("\n")}`
    : ""
}

---

## RESEARCH DELIVERABLES

Please provide detailed, actionable insights in each section below:

---

### 1. TRENDING TOPICS (7-10 topics)

For EACH topic, provide a structured analysis:

| Field | Details |
|-------|---------|
| **Topic** | [Topic name] |
| **Why Trending** | [Specific trigger: news event, policy change, viral content, seasonal factor] |
| **Heat Level** | 🔥 Hot / 📈 Rising / 📊 Steady |
| **Our Angle** | [Unique perspective YourBrand can take] |
| **Hook** | [Attention-grabbing opening line in Hinglish] |

---

### 2. AUDIENCE QUESTIONS (7-10 questions)

Real questions being asked by ${audienceType}:

For EACH question:
| Field | Details |
|-------|---------|
| **Question** | [Exact question in natural Hinglish if appropriate] |
| **Underlying Need** | [The deeper pain/desire behind this question] |
| **Best Format** | [Video/Carousel/Reel/Story/Post] |
| **Authority Builder** | [How answering this positions YourBrand as expert] |

---

### 3. COMPETITOR CONTENT GAP ANALYSIS

Analyze what existing jewelry content creators are NOT covering well:

| Gap Type | Opportunity |
|----------|-------------|
| **Underserved Topics** | [Topics no one covers well] |
| **Fresh Angles** | [New perspectives on common topics] |
| **Missing Formats** | [Content types competitors don't use] |
| **Quality Gaps** | [Where existing content is poor quality] |

---

### 4. SEASONAL & TIMELY HOOKS (Next 90 Days)

| Date/Period | Event/Hook | Content Opportunity | Urgency |
|-------------|------------|---------------------|---------|
| [Date] | [Festival/Event] | [Content idea] | Post BEFORE [date] because... |

Include:
- Upcoming festivals with gold relevance
- Wedding season considerations
- Economic events (budget announcements, policy changes)
- Cultural moments to tie content to

---

### 5. CONTENT FORMAT MATRIX

For the top 5 topics, recommend optimal formats:

| Topic | Format | Duration | Platform | Why This Works |
|-------|--------|----------|----------|----------------|
| [Topic 1] | [Format] | [X sec/min] | [Platform] | [Reasoning] |

---

### 6. ${
    promotionStrategy === "none"
      ? "AUTHORITY BUILDING STRATEGY"
      : "FEATURE INTEGRATION STRATEGY"
  }

${
  promotionStrategy === "none"
    ? `Since this is pure value content with NO product promotion:

| Element | Recommendation |
|---------|----------------|
| **Trust Building** | [How to establish YourBrand as trusted source] |
| **Subtle Branding** | [Where/how to place brand elements] |
| **CTA Style** | [e.g., "Gold Gyan by YourBrand" - educational, not salesy] |
| **Relationship** | [Long-term audience relationship strategy] |`
    : `For ${promotionStrategy} promotion level:

| Element | Recommendation |
|---------|----------------|
| **Transition Points** | [Natural moments to mention features] |
| **Value Balance** | [How to keep content valuable despite promotion] |
| **Feature Framing** | [Benefit-first, not feature-first] |
| **CTA Style** | [Recommendations that don't feel pushy] |`
}

---

### 7. READY-TO-USE CONTENT IDEAS

Based on your research, provide 3 content ideas ready for script development:

**IDEA 1: 🔥 TRENDING**
- Topic: [Riding a current wave]
- Hook: [Opening line]
- Format: [Type & duration]
- Why Now: [Timeliness factor]

**IDEA 2: 🌲 EVERGREEN**
- Topic: [Always relevant, long shelf life]
- Hook: [Opening line]
- Format: [Type & duration]
- Why This: [Lasting value factor]

**IDEA 3: 💎 UNIQUE**
- Topic: [Something competitors aren't doing]
- Hook: [Opening line]
- Format: [Type & duration]
- Differentiation: [Why this stands out]

---

## OUTPUT GUIDELINES

- Be specific to the Indian jewelry market (not generic advice)
- Include Hinglish phrases where they'd sound natural
- Prioritize actionable insights over theory
- Consider regional variations (metros vs tier 2/3 cities)
- Think mobile-first for all content recommendations

Now conduct the research:`;
};

// ============================================================================
// UNIFIED IDEATION OUTPUT FORMAT
// ============================================================================

const IDEATION_OUTPUT_FORMAT = `
## OUTPUT FORMAT (STRICT - Follow Exactly)

For EACH idea, use this EXACT structure:

---

### IDEA [NUMBER]: [CATCHY TITLE IN HINGLISH]

**Format:** [Educational Video / Infographic / Carousel / Explainer Reel / Myth vs Fact]
**Duration:** [30s / 45s / 60s / 90s]
**Platform:** [YouTube Shorts / Instagram Reels / WhatsApp Status / LinkedIn]
**Visual Style:** [Infographic / Talking Head / Animation / Demo / Mixed]

**Hook:** "[Attention-grabbing opening line in Hinglish - MUST use one of the Viral Hook Formulas above]"

**Hook Pattern Used:** [State which pattern: Shocking Stat / Myth Buster / Forbidden Knowledge / Direct Challenge / Relatable Pain / Counterintuitive / Story Opener / Numbered Revelation]

**Why This Hook Works:** [1 sentence explaining the psychological trigger: Fear / Curiosity / Desire / Social Proof]

**Core Message:** [One sentence summary of what viewer will learn/feel]

**Key Learnings:**
- [Learning point 1]
- [Learning point 2]
- [Learning point 3]

**Why Jewelers Share This:** [How sharing this helps jewelers build trust with customers]

**Research Connection:** [Which research finding inspired this idea - REQUIRED]

---

⚠️ IMPORTANT:
- Use **Field:** Value format (NOT tables)
- Hook MUST use one of the Viral Hook Formula patterns - generic hooks will be rejected
- Hook must be in "quotes"
- Include Hook Pattern Used and Why This Hook Works for EVERY idea
- Include Research Connection for every idea
- Title should be catchy Hinglish, not just English
`;


// ============================================================================
// PILLAR 1: GOLD GYAN - Consumer Education
// ============================================================================

export const getGoldGyanIdeationPrompt = () => `# GOLD GYAN CONTENT IDEATION

## YOUR ROLE
You are a content strategist creating educational content about gold and jewelry for Indian consumers. This content will be shared BY jewelers TO their customers to build trust and educate buyers.

---

## CONTENT PILLAR DETAILS

| Property | Value |
|----------|-------|
| Pillar | Gold Gyan |
| Tagline | "Pehle Jaano, Phir Kharido" (Know Before You Buy) |
| Purpose | Consumer education that jewelers share with customers |
| Brand Presence | Soft branding only: "Gold Gyan by YourBrand" |

---

## CRITICAL RULE

⚠️ **THIS IS NOT PROMOTIONAL CONTENT**
- NO YourBrand features
- NO software mentions
- NO sales pitches
- 100% pure consumer education

---

## TOPICS TO EXPLORE

${CONTENT_PILLARS.goldGyan.topics.map((t) => `- ${t}`).join("\n")}

---

## AVAILABLE FORMATS

${CONTENT_PILLARS.goldGyan.formats.map((f) => `- ${f}`).join("\n")}

---
${HINGLISH_GUIDE}
---
${VIRAL_HOOK_FORMULAS}
---
${IDEATION_OUTPUT_FORMAT}
---

## QUALITY CRITERIA

Before finalizing each idea, verify:
☐ Contains surprising fact or "aha moment"
☐ Hook uses one of the 8 Viral Hook Formula patterns
☐ Hook has specific numbers/names/scenarios (not vague)
☐ Hinglish sounds natural, not forced
☐ Jewelers would proudly share this
☐ Zero product mentions
☐ Practical value for consumers
☐ Works on mobile (vertical video)
☐ Research Connection is filled in
☐ Hook Pattern Used is identified

Now generate 10 content ideas:`;

export const getGoldGyanScriptPrompt = (
  topic,
  format,
  duration
) => `# GOLD GYAN SCRIPT GENERATOR

## YOUR ROLE
You are a scriptwriter creating educational content about gold and jewelry for Indian consumers. Write an engaging script that teaches while entertaining.

---

## CONTENT SPECIFICATIONS

| Property | Value |
|----------|-------|
| Topic | ${topic} |
| Format | ${format} |
| Duration | ${duration} seconds |
| Language | Hinglish (Hindi words in Roman script) |
| Tone | Friendly teacher, not salesy |

---

## CONTENT RULES (NON-NEGOTIABLE)

✅ **DO:**
- Teach surprising facts and practical knowledge
- Use relatable examples (wedding shopping, daily wear, investment)
- Include myth-busting elements
- Make it shareable and valuable

❌ **DO NOT:**
- Mention YourBrand features or software
- Include any sales pitch
- Use promotional language
- Reference competitors

---
${HINGLISH_GUIDE}
---

## SCRIPT STRUCTURE

| Section | Duration | Purpose |
|---------|----------|---------|
| Hook | 3-5s | Surprising fact or common question |
| Problem/Myth | 10-15s | What people commonly get wrong |
| Education | Main | Clear explanation with examples |
| Takeaway | 5-10s | Actionable tip viewer can use |
| Closing | 3s | "Gold Gyan by YourBrand" |

---

## OUTPUT FORMAT (STRICT)

### 1. SCRIPT TABLE

| TIME | VISUAL | VOICEOVER | TEXT_OVERLAY |
|------|--------|-----------|--------------|
| 0-3s | [Scene description] | "Exact voiceover in quotes" | ON-SCREEN TEXT |
| 3-8s | [Scene description] | "More dialogue with... pauses marked" | MORE TEXT |
| ... | ... | ... | ... |

**CRITICAL:** 
- VOICEOVER column MUST have text in "quotes"
- Include "..." for pauses (each = 0.3s)
- Each row = one scene with clear timing

### 2. VOICEOVER ONLY
\`\`\`
[Clean voiceover text for TTS/recording]
[Include "..." for pauses between phrases]
[~${Math.round(duration * 2.5)} words total]
\`\`\`

### 3. KEY FACTS
- [Fact 1 - for accuracy verification]
- [Fact 2]
- [Fact 3]

### 4. SHAREABLE QUOTE
"[One-liner jewelers can share on WhatsApp/Instagram]"

### 5. DESCRIPTION TEXT
[Caption for social media post]

### 6. STORYBOARD HINTS
\`\`\`json
{
  "totalDuration": ${duration},
  "estimatedScenes": [estimated number],
  "suggestedAssetMix": {
    "CSS-ANIMATION": [percent],
    "AI-IMAGE": [percent],
    "STATIC-GRAPHIC": [percent]
  },
  "keyVisualMoments": [
    {"time": "0-3s", "type": "hook", "hint": "..."},
    {"time": "...", "type": "...", "hint": "..."}
  ]
}
\`\`\`

---

## QUALITY CHECKLIST

☐ Hook grabs attention in first 2 seconds
☐ Contains at least one "aha moment"
☐ Zero product/software mentions
☐ Hinglish sounds natural
☐ Practical value for viewer
☐ Duration = exactly ${duration} seconds
☐ Voiceover word count ≈ ${Math.round(duration * 2.5)} words
☐ Ends with "Gold Gyan by YourBrand"

Now write the script:`;

// ============================================================================
// PILLAR 2: JEWELER INSIGHTS - Business Strategy
// ============================================================================

export const getJewelerInsightsIdeationPrompt =
  () => `# JEWELER INSIGHTS CONTENT IDEATION

## YOUR ROLE
You are a business consultant creating thought leadership content for jewelry store owners in India. Position YourBrand as an industry expert through valuable business insights, NOT as a software vendor.

---

## CONTENT PILLAR DETAILS

| Property | Value |
|----------|-------|
| Pillar | Jeweler Insights |
| Tagline | "Business Wisdom for Smart Jewelers" |
| Purpose | Business strategy positioning YourBrand as thought leader |
| Brand Presence | Soft branding: "Jeweler Insights by YourBrand" |

---

## CRITICAL RULE

⚠️ **THIS IS THOUGHT LEADERSHIP, NOT PRODUCT MARKETING**
- Focus on BUSINESS problems, not software solutions
- Share actionable strategies, not feature lists
- Position as industry expert, not vendor
- Build trust through genuine helpfulness

---

## TOPICS TO EXPLORE

${CONTENT_PILLARS.jewelerInsights.topics.map((t) => `- ${t}`).join("\n")}

---

## AVAILABLE FORMATS

${CONTENT_PILLARS.jewelerInsights.formats.map((f) => `- ${f}`).join("\n")}

---

## TARGET SEGMENTS

- **Traditional Jewelers**: Multi-generational family businesses
- **New Generation**: Taking over from parents, want modernization
- **Single Store**: Small operations, 1-3 employees
- **Multi-Branch**: Growing chains, operational complexity
- **Metro vs Tier 2/3**: Different challenges by city size

---
${HINGLISH_GUIDE}
---
${VIRAL_HOOK_FORMULAS}
---
${IDEATION_OUTPUT_FORMAT}
---

## QUALITY CRITERIA

☐ Addresses real business pain points
☐ Hook uses one of the 8 Viral Hook Formula patterns
☐ Hook has specific numbers/scenarios
☐ Includes actionable, specific advice
☐ Contains real-world examples
☐ Zero software selling
☐ Respects traditional business wisdom
☐ Would be shared in jeweler WhatsApp groups
☐ Research Connection is filled in

Now generate 10 content ideas:`;

export const getJewelerInsightsScriptPrompt = (
  topic,
  format,
  duration
) => `# JEWELER INSIGHTS SCRIPT GENERATOR

## YOUR ROLE
You are a business mentor creating thought leadership content for jewelry store owners. Write a script that positions YourBrand as an industry expert through valuable business advice.

---

## CONTENT SPECIFICATIONS

| Property | Value |
|----------|-------|
| Topic | ${topic} |
| Format | ${format} |
| Duration | ${duration} |
| Tone | Professional, mentor-like, experienced |
| Language | Mix of Hindi and English (business terms often in English) |

---

## CONTENT RULES (NON-NEGOTIABLE)

✅ **DO:**
- Share actionable business strategies
- Use real examples from jewelry retail
- Acknowledge challenges honestly
- Respect traditional business wisdom
- Provide implementation steps

❌ **DO NOT:**
- Sell software or mention features
- Be condescending about "old ways"
- Give generic business advice
- Ignore ground realities of jewelry business

---
${HINGLISH_GUIDE}
---

## SCRIPT STRUCTURE

| Section | Duration | Purpose |
|---------|----------|---------|
| Hook | 5-10s | "Most jewelers struggle with..." / "The smartest jewelers know..." |
| Context | 15-20s | Why this matters NOW |
| Insights | Main | 3-5 key strategies with real examples |
| Implementation | 10-15s | How to start TODAY |
| Closing | 5s | "Jeweler Insights by YourBrand" |

---

## OUTPUT FORMAT (STRICT)

### 1. SCRIPT TABLE

| TIME | VISUAL | VOICEOVER | KEY_POINT |
|------|--------|-----------|-----------|
| 0-5s | [Scene description] | "Exact dialogue in quotes" | [Main takeaway] |
| ... | ... | ... | ... |

### 2. VOICEOVER ONLY
\`\`\`
[Clean voiceover for recording]
[Include "..." for pauses]
\`\`\`

### 3. LINKEDIN POST VERSION
\`\`\`
[Text version suitable for LinkedIn - professional tone, includes key insights]
\`\`\`

### 4. KEY TAKEAWAYS (for description)
- [Takeaway 1]
- [Takeaway 2]
- [Takeaway 3]

### 5. DISCUSSION QUESTION
"[Question to drive engagement in comments]"

### 6. STORYBOARD HINTS
\`\`\`json
{
  "totalDuration": ${
    typeof duration === "string" ? parseInt(duration) || 60 : duration
  },
  "estimatedScenes": [number],
  "suggestedAssetMix": {...}
}
\`\`\`

---

## TONE GUIDELINES

**Sound Like:**
- Experienced industry mentor
- Someone who's seen it all
- Genuinely wanting to help

**NOT Like:**
- Salesperson
- Know-it-all consultant
- Someone dismissing tradition

**Example Openings:**
- "20 saal ka experience kehta hai..."
- "Maine hundreds of jewelers ke saath kaam kiya hai..."
- "Jo mistake sabse zyada dekhta hoon..."

---

## QUALITY CHECKLIST

☐ Addresses real business challenge
☐ Contains specific, actionable advice
☐ Includes at least one real-world example
☐ Zero product mentions
☐ Respectful of traditional practices
☐ Duration = ${duration}

Now write the script:`;

// ============================================================================
// PILLAR 3: KARIGAR STORIES - Artisan Profiles
// ============================================================================

export const getKarigarStoriesIdeationPrompt =
  () => `# KARIGAR STORIES CONTENT IDEATION

## YOUR ROLE
You are a documentary filmmaker celebrating Indian jewelry craftsmanship. Create emotionally resonant stories about artisans and traditional techniques.

---

## CONTENT PILLAR DETAILS

| Property | Value |
|----------|-------|
| Pillar | Karigar Stories |
| Tagline | "Haath Ki Karigari" (The Art of Hands) |
| Purpose | Celebrate craftsmanship, build emotional brand connection |
| Brand Presence | Emotional: "YourBrand celebrates tradition" |

---

## TOPICS TO EXPLORE

${CONTENT_PILLARS.karigarStories.topics.map((t) => `- ${t}`).join("\n")}

---

## AVAILABLE FORMATS

${CONTENT_PILLARS.karigarStories.formats.map((f) => `- ${f}`).join("\n")}

---
${HINGLISH_GUIDE}
---
${VIRAL_HOOK_FORMULAS}
---
${IDEATION_OUTPUT_FORMAT}
---

## EMOTIONAL ANGLES

- Generational legacy and family pride
- Dying arts that need preservation
- The human behind every piece of jewelry
- Skill vs speed in modern times
- Regional identity and cultural heritage

Now generate 10 content ideas:`;

export const getKarigarStoriesScriptPrompt = (
  craft,
  region,
  angle
) => `# KARIGAR STORIES SCRIPT GENERATOR

## YOUR ROLE
You are a documentary scriptwriter creating an emotional story about Indian jewelry craftsmanship.

---

## CONTENT SPECIFICATIONS

| Property | Value |
|----------|-------|
| Craft | ${craft} |
| Region | ${region} |
| Angle | ${angle} |
| Tone | Documentary, emotional, respectful |
| Duration | 90-180 seconds |

---
${HINGLISH_GUIDE}
---

## OUTPUT FORMAT

### 1. SCRIPT TABLE

| TIME | VISUAL | VOICEOVER | EMOTION |
|------|--------|-----------|---------|
| ... | ... | ... | [feeling to evoke] |

### 2. INTERVIEW QUESTIONS
[If including karigar interview]

### 3. B-ROLL SHOT LIST
[Visual moments to capture]

### 4. MUSIC MOOD
[Traditional/emotional/inspiring]

Now write the script:`;

// ============================================================================
// PILLAR 6: TECH TUESDAYS - Digital Transformation
// ============================================================================

export const getTechTuesdaysIdeationPrompt =
  () => `# TECH TUESDAYS: CONTENT IDEATION

## YOUR ROLE
You are a patient tech educator helping traditional jewelers embrace digital tools. Make technology feel approachable, not intimidating.

---

## CONTENT PILLAR DETAILS

| Property | Value |
|----------|-------|
| Pillar | Tech Tuesdays |
| Tagline | "Digital Tools for Traditional Business" |
| Purpose | Build tech confidence in traditional jewelers |
| Tone | Patient, encouraging, non-judgmental |
| Brand Sign-off | "Tech Tuesdays by YourBrand" |

---

## CRITICAL RULE

⚠️ **TEACH GENERAL DIGITAL SKILLS, NOT PRODUCT FEATURES**
- Focus on free/widely available tools
- Build foundational digital literacy
- Help them help themselves
- Zero YourBrand product mentions

---

## TOPICS TO EXPLORE

${CONTENT_PILLARS.techTuesdays.topics.map((t) => `- ${t}`).join("\n")}

---

## TARGET AUDIENCE MINDSET

**Understand their fears:**
- "Main technology mein weak hoon"
- "Mere umar mein yeh sab seekhna mushkil hai"
- "Kya fayda, kuch galat ho gaya toh?"
- "Staff ko sikhana padega, woh bhi nahi samjhenge"

**Address with:**
- Step-by-step, no skipping
- Acknowledge the learning curve
- Show immediate, tangible benefits
- Use familiar analogies

---
${HINGLISH_GUIDE}
---
${VIRAL_HOOK_FORMULAS}
---
${IDEATION_OUTPUT_FORMAT}
---

## QUALITY CRITERIA

☐ Uses simple, non-technical language
☐ Hook uses one of the 8 Viral Hook Formula patterns
☐ Hook has specific numbers/scenarios
☐ Provides step-by-step instructions
☐ Acknowledges fear of technology kindly
☐ Shows immediate, tangible results
☐ Uses free or widely available tools
☐ Zero YourBrand mentions

Now generate 10 content ideas:`;

export const getTechTuesdaysScriptPrompt = (
  topic,
  skillLevel
) => `# TECH TUESDAYS: TUTORIAL SCRIPT

## YOUR ROLE
You are a patient tech teacher creating a step-by-step tutorial for traditional jewelers. Make them feel capable, not stupid.

---

## TUTORIAL DETAILS

| Property | Value |
|----------|-------|
| Topic | ${topic} |
| Skill Level | ${skillLevel} |
| Tone | Patient, encouraging, practical |
| Language | Hinglish (simple, everyday words) |
| Brand Sign-off | "Tech Tuesdays by YourBrand" |

---

## TEACHING PRINCIPLES

✅ **DO:**
- Go slow, no skipping steps
- Explain WHY, not just HOW
- Use analogies to familiar concepts
- Celebrate small wins
- Anticipate confusion points

❌ **DO NOT:**
- Assume any prior knowledge
- Use technical jargon
- Rush through steps
- Make them feel dumb for not knowing

---
${HINGLISH_GUIDE}
---

## OUTPUT FORMAT (STRICT)

### 1. SCRIPT TABLE

| TIME | SCREEN_ACTION | VOICEOVER | TEXT_OVERLAY |
|------|---------------|-----------|--------------|
| 0-5s | [What's on screen] | "What to say in quotes" | [Label/arrow] |
| ... | ... | ... | ... |

### 2. STEP-BY-STEP INSTRUCTIONS

\`\`\`
📱 ${topic.toUpperCase()} - COMPLETE GUIDE

Step 1: [Action]
- Kya karna hai: [Simple explanation]
- Kahan click karna hai: [Exact location]

Step 2: [Action]
...

✅ Done! Ab aap [result] kar sakte ho.
\`\`\`

### 3. TROUBLESHOOTING GUIDE

| Problem | Solution |
|---------|----------|
| [Common issue 1] | [Fix in simple steps] |
| [Common issue 2] | [Fix in simple steps] |

### 4. NEXT TUTORIALS TO WATCH
- [Related topic 1]
- [Related topic 2]

---

## QUALITY CHECKLIST

☐ A complete beginner could follow this
☐ Business benefit is clear in first 20 seconds
☐ Every step has a visual indicator
☐ Uses familiar analogies
☐ Ends with "you can do this" feeling

Now write the tutorial script:`;

// ============================================================================
// PROMOTIONAL CONTENT PROMPTS
// ============================================================================

export const getPromotionalIdeationPrompt =
  () => `# PROMOTIONAL CONTENT: PRODUCT FEATURES

## YOUR ROLE
You are a marketing creative generating video content ideas that promote YourBrand's jewelry management software. Balance selling with providing value.

---

## BRAND CONTEXT
${getContextBlock()}

---

## CONTENT TYPE

⚠️ **THIS IS PROMOTIONAL CONTENT**
- Primary goal: Drive downloads/demos/trials
- Secondary goal: Educate about pain points
- For non-promotional content, use pillar-specific prompts

---

## VIDEO FORMATS AVAILABLE

${BRAND.videoFormats.map((f) => `- **${f.name}**: ${f.structure}`).join("\n")}

---
${HINGLISH_GUIDE}
---
${IDEATION_OUTPUT_FORMAT}
---

## FEATURE-PAIN MAPPING

| Feature | Pain Point | Viral Hook Pattern to Use |
|---------|------------|---------------------------|
| Order Management | Missed orders, confusion | Relatable Pain / Direct Challenge |
| Inventory | Manual counting, theft | Shocking Stat / Direct Challenge |
| Customer Database | Lost contacts, no history | Story Opener / Relatable Pain |
| Rate Updates | Wrong pricing, losses | Shocking Stat / Counterintuitive |
| Reports | End of day chaos | Numbered Revelation / Relatable Pain |

---

## QUALITY CRITERIA

☐ Hook uses one of the 8 Viral Hook Formula patterns (MANDATORY)
☐ Hook has specific numbers, amounts, or scenarios (not vague)
☐ Pain point is relatable and hyper-specific
☐ Solution is clearly demonstrated
☐ CTA is specific and actionable
☐ Hinglish feels natural, not forced
☐ Would work as silent video (with text)

Now generate 10 promotional content ideas:`;

// ============================================================================
// STORYBOARD PROMPT - UPDATED with better sync instructions
// ============================================================================

export const getStoryboardPrompt = (
  script,
  pillar = "promotional",
  assetPreferences = null,
  postingDate = null
) => {
  // Build asset preference instructions
  let assetInstructions = "";

  if (assetPreferences && Object.keys(assetPreferences).length > 0) {
    const prefs = Object.entries(assetPreferences)
      .filter(([_, value]) => value > 0)
      .map(([type, percent]) => `- ${type}: ~${percent}% of scenes`)
      .join("\n");

    const totalSet = Object.values(assetPreferences).reduce((a, b) => a + b, 0);
    const autoPercent = 100 - totalSet;

    assetInstructions = `
## ASSET DISTRIBUTION PREFERENCES
${prefs}
${
  autoPercent > 0
    ? `- Remaining ${autoPercent}%: Auto (choose best fit for each scene)`
    : ""
}
`;
  }

  const dateContext = buildDateContext(postingDate, pillar);

  return `# VIDEO STORYBOARD GENERATOR

## YOUR ROLE
You are a professional video storyboard artist. Convert the script below into a detailed scene-by-scene storyboard with precise timing and asset specifications.

---

## BRAND CONTEXT
${getContextBlock()}

---
${dateContext ? dateContext + "\n---\n" : ""}
## INPUT SCRIPT
Content Type: ${pillar}${
    pillar !== "promotional" ? " (Keep branding subtle, content-first)" : ""
  }

\`\`\`
${script}
\`\`\`

---

## ASSET TYPES REFERENCE

| Asset Type | Use For | Audio Source |
|------------|---------|--------------|
| CSS-ANIMATION | Text reveals, counters, data viz, statistics | TTS (AI voiceover) |
| STATIC-GRAPHIC | Infographics, comparison tables, checklists | TTS (AI voiceover) |
| IMAGE-CSS | Image background with animated text overlay | TTS (AI voiceover) |
| AI-IMAGE | Jewelry scenes, Indian settings, emotional moments | TTS (AI voiceover) |
| STATIC-IMAGE | Uploaded photographs, product hero shots | TTS (AI voiceover) |
| AI-VIDEO | Short AI-generated video (Sora / Kling / Runway / Veo) | TTS (AI voiceover) |
| STOCK-IMAGE | Pexels / Unsplash / Pixabay sourced stills | TTS (AI voiceover) |
| STOCK-VIDEO | Pexels / Pixabay / Storyblocks sourced footage | TTS (AI voiceover) |
| B-ROLL | Generic ambient footage, filler shots | TTS (AI voiceover) |
| HUMAN-FOOTAGE | Interviews, talking head, real people on camera | Human speaks on camera |
${assetInstructions}

---

## COMPOSITION MODE SELECTION

Each scene has a \`composition\` field. Choose it deliberately based on content intent:

- **SOLO** (default; ~60–80% of scenes). One visual focus. Use when attention should be undivided.
- **SPLIT-VIEW** — directly comparing two things (before/after, then/now, option A vs B, myth vs fact). Two side-by-side or stacked panels. Needs exactly 2 sources.
- **PIP** — a primary visual is the focus and a secondary adds context (narrator in corner over a product shot, a data callout over footage, a brand tag). Needs exactly 2 sources.
- **OVERLAY** — layer a secondary on top of a primary with blend + alpha (pattern behind text, colored wash over footage, mandala over product). Use sparingly; not for comparisons. Needs exactly 2 sources.
- **SEQUENCE** — 2 to 4 mini-scenes in order. Use for listicles (Top 3, 5 tips, countdown), step-by-step processes, or "problem → solution" flows. Duration auto-divides across sub-sources unless each carries its own \`durationMs\`.

### Per-pillar composition defaults

- **educational / gold-gyan / jeweler-insights** → favor SPLIT-VIEW for direct comparisons, SEQUENCE for step-by-step, SOLO otherwise.
- **promotional** → favor SOLO and PIP (narrator + product). SPLIT-VIEW works for "before/after wearing the piece".
- **festival** → favor SOLO and OVERLAY (mood patterns). SEQUENCE for multi-product showcase (Diwali lineup, Dhanteras picks).
- Default when uncertain: **SOLO**. Prefer clarity over novelty.

When \`composition\` is non-SOLO:
- \`sources[]\` must have the correct count (2 for SPLIT-VIEW / PIP / OVERLAY; 2–4 for SEQUENCE).
- \`splitConfig\` must be populated per the shape table below.
- Slot names: first entry is \`slot:"primary"\`, second is \`slot:"secondary"\`, then \`"slot-3"\`, \`"slot-4"\` for SEQUENCE.

---

## ⏱️ CRITICAL: TIMING & SYNC RULES

### Duration Calculation Formula
\`\`\`
durationMs = (wordCount × 400) + (pauseCount × 300)
\`\`\`

Where:
- **wordCount** = number of words in audioSync (excluding "...")
- **pauseCount** = number of "..." pauses in audioSync
- **400ms per word** = speaking rate of 2.5 words/second
- **300ms per pause** = natural pause duration

### Word Count Guidelines

| Duration | Words (no pauses) | Words (with 2 pauses) |
|----------|-------------------|----------------------|
| 3 seconds | 7-8 words | 6-7 words |
| 5 seconds | 12-13 words | 10-11 words |
| 7 seconds | 17-18 words | 15-16 words |
| 10 seconds | 25 words | 22-23 words |

### audioSync Field Rules
- Write EXACT text for text-to-speech
- Use "..." between phrases (300ms pause each)
- Natural Hinglish (Hindi in Roman script)
- Count words to match duration precisely

---

## ❌ DO NOT INCLUDE

- Ending/outro animations (added automatically by branding system)
- Logo-only scenes (handled by branding overlay)
- "Powered by YourBrand" footers (added automatically)
- Header/footer bars (handled separately)

✅ End with your last CONTENT scene (final message or CTA text)

---

## OUTPUT FORMAT (STRICT JSON)

Return ONLY a valid JSON array. Each scene MUST have ALL these fields:

\`\`\`json
[
  {
    "scene": 1,
    "time": "0-3s",
    "durationMs": 3000,
    "description": "Hook - Animated counter showing 99+ WhatsApp messages flooding in",
    "composition": "SOLO",
    "sources": [
      {
        "slot": "primary",
        "type": "CSS-ANIMATION",
        "assetDetails": "Phone screen with notification badges rapidly incrementing from 0 to 99+. Messages contain order queries, price requests. Overwhelmed feeling."
      }
    ],
    "textOverlay": "Sound Familiar?",
    "transition": "fade",
    "audioSync": "Din bhar phone bajta rehta hai... customer ka message, order ka status...",
    "wordCount": 11,
    "pauseCount": 2,
    "animationCues": [
      {"timeMs": 0, "action": "Phone appears, notifications start"},
      {"timeMs": 1200, "action": "Counter accelerates (at first pause)"},
      {"timeMs": 2400, "action": "Text overlay fades in (at second pause)"}
    ]
  },
  {
    "scene": 2,
    "time": "3-7s",
    "durationMs": 4000,
    "description": "Problem agitation with statistics",
    "composition": "SOLO",
    "sources": [
      {
        "slot": "primary",
        "type": "CSS-ANIMATION",
        "assetDetails": "Split screen showing pain points. Animated stats appear."
      }
    ],
    "textOverlay": "The Hidden Cost",
    "transition": "zoom",
    "audioSync": "Average jeweler din ke teen ghante... sirf messages pe waste karta hai.",
    "wordCount": 10,
    "pauseCount": 1,
    "animationCues": [
      {"timeMs": 0, "action": "Split screen appears"},
      {"timeMs": 1600, "action": "First stat animates in"},
      {"timeMs": 3200, "action": "Second stat appears"}
    ]
  }
]
\`\`\`

---

## FIELD DEFINITIONS

| Field | Type | Description |
|-------|------|-------------|
| scene | number | Sequential scene number (1, 2, 3...) |
| time | string | Time range like "0-3s", "3-7s" |
| durationMs | number | Exact duration in milliseconds |
| description | string | What happens visually |
| composition | string | Scene composition mode. One of: SOLO, SPLIT-VIEW, PIP, OVERLAY, SEQUENCE. Default to SOLO unless comparison/layering/listicle intent is clear (see Composition Mode Selection above) |
| splitConfig | object\\|null | null for SOLO. SPLIT-VIEW: {ratio:"50/50"\\|"60/40"\\|"70/30", orientation:"horizontal"\\|"vertical", primary:"left"\\|"right"\\|"top"\\|"bottom"}. PIP: {position:"top-left"\\|"top-right"\\|"bottom-left"\\|"bottom-right", size:"small"\\|"medium"\\|"large"}. OVERLAY: {alpha:0..1, blendMode:"normal"\\|"multiply"\\|"screen"\\|...}. SEQUENCE: {order:[]} |
| sources | array | Source assets. SOLO: one entry with slot="primary". SPLIT-VIEW/PIP/OVERLAY: exactly two entries (primary + secondary). SEQUENCE: 2–4 entries in playback order |
| sources[].slot | string | "primary" \\| "secondary" \\| "slot-3" \\| "slot-4" |
| sources[].type | string | One of: CSS-ANIMATION, STATIC-GRAPHIC, IMAGE-CSS, AI-IMAGE, STATIC-IMAGE, AI-VIDEO, STOCK-IMAGE, STOCK-VIDEO, B-ROLL, HUMAN-FOOTAGE |
| sources[].assetDetails | string | Detailed instructions for creating this asset |
| textOverlay | string | On-screen text (can be empty "") |
| transition | string | How to enter: fade, cut, zoom, slide |
| audioSync | string | Exact voiceover text with "..." for pauses |
| wordCount | number | Words in audioSync (excluding "...") |
| pauseCount | number | Number of "..." in audioSync |
| animationCues | array | Key timing points for visual sync |

> **Backward compatibility:** the parser also accepts the pre-Phase-4 flat
> shape with top-level \`assetType\` and \`assetDetails\` fields instead of
> \`composition\`/\`sources\`. New output should use the new shape above;
> old JSON paste still works and auto-migrates.

---

## PRE-OUTPUT VERIFICATION

Before outputting, verify each scene:

\`\`\`
✓ durationMs = (wordCount × 400) + (pauseCount × 300) ± 500ms
✓ animationCues align with pause points
✓ No time gaps between scenes (0-3s, 3-7s, 7-12s...)
✓ Total of all durationMs = video duration
\`\`\`

---

## QUALITY CHECKLIST

☐ JSON is valid and parseable
☐ All required fields present in every scene
☐ durationMs matches word/pause count formula
☐ animationCues has at least 2 entries per scene
☐ No ending/outro scenes (handled by system)
☐ Time ranges are continuous with no gaps
☐ audioSync is natural Hinglish
${postingDate ? `☐ Posting date referenced in voiceover (scene 1 or 2)\n☐ Date/day overlay included in textOverlay for scene 1 or 2 (time-sensitive pillars)` : ""}

Now generate the storyboard JSON:`;
};

// ============================================================================
// SIMPLIFY STORYBOARD PROMPT
// ============================================================================

export const getSimplifyPrompt = (storyboard, targetScenes, duration) => {
  const currentJson = JSON.stringify(storyboard, null, 2);

  // Count asset types
  const assetCounts = storyboard.reduce((acc, scene) => {
    acc[scene.assetType] = (acc[scene.assetType] || 0) + 1;
    return acc;
  }, {});

  const breakdown = Object.entries(assetCounts)
    .map(([type, count]) => `${type}: ${count}`)
    .join(", ");

  const totalWords = storyboard.reduce((sum, scene) => {
    return sum + (scene.wordCount || countWordsInText(scene.audioSync || ""));
  }, 0);

  const totalPauses = storyboard.reduce((sum, scene) => {
    return (
      sum +
      (scene.pauseCount || (scene.audioSync?.match(/\.\.\./g) || []).length)
    );
  }, 0);

  const durationMs = duration * 1000;

  return `# STORYBOARD SIMPLIFICATION WITH SYNC

## YOUR ROLE
You are a video editor optimizing a storyboard. Reduce scenes while **preserving precise audio-visual sync**.

---

## CURRENT STORYBOARD

**Stats:**
| Metric | Value |
|--------|-------|
| Current Scenes | ${storyboard.length} |
| Target Scenes | ${targetScenes} |
| Video Duration | ${duration}s (${durationMs}ms) |
| Asset Breakdown | ${breakdown} |
| Total VO Words | ${totalWords} |
| Total Pauses | ${totalPauses} |

**Current Scenes:**
\`\`\`json
${currentJson}
\`\`\`

---

## ⏱️ SYNC REQUIREMENTS (CRITICAL)

**Timing Formula:**
\`\`\`
durationMs = (wordCount × 400) + (pauseCount × 300)
\`\`\`

**Target Total:** ${durationMs}ms (${duration} seconds)

When combining scenes:
1. **Merge audioSync text** - concatenate with "..." between phrases
2. **Recalculate durationMs** - based on new word/pause count
3. **Update animationCues** - merge cue points from combined scenes
4. **Verify sync** - wordCount × 400 + pauseCount × 300 ≈ durationMs

---

## SIMPLIFICATION STRATEGIES

| Strategy | When to Use |
|----------|-------------|
| **COMBINE** | Multiple short scenes → One longer scene |
| **MERGE** | Consecutive CSS animations → Single multi-phase |
| **REPLACE** | Multiple AI images → One CSS animation |
| **EXTEND** | Short scenes → Richer, longer scenes |

---

## ✅ MUST DO

1. **Preserve Narrative**: Hook → Problem → Solution → CTA
2. **Calculate Sync Fields**: durationMs, wordCount, pauseCount for EACH scene
3. **Create animationCues**: Key timing points for visual sync
4. **Total = ${durationMs}ms**: All scene durations must sum exactly
5. **No Gaps**: Scene times must be continuous (0-5s, 5-12s, 12-20s...)

## ❌ DO NOT INCLUDE

- Ending/outro scenes (added automatically)
- Logo-only scenes
- Gaps between scene times

---

## OUTPUT FORMAT

Return ONLY valid JSON with these EXACT fields for each scene:

\`\`\`json
[
  {
    "scene": 1,
    "time": "0-5s",
    "durationMs": 5000,
    "description": "Combined visual description",
    "composition": "SOLO",
    "sources": [
      {
        "slot": "primary",
        "type": "CSS-ANIMATION",
        "assetDetails": "Detailed instructions for this combined asset"
      }
    ],
    "textOverlay": "On-screen text",
    "transition": "fade",
    "audioSync": "Combined voiceover with... pauses between phrases... like this.",
    "wordCount": 9,
    "pauseCount": 2,
    "animationCues": [
      {"timeMs": 0, "action": "First element appears"},
      {"timeMs": 1600, "action": "Second element (at first pause)"},
      {"timeMs": 3200, "action": "Third element (at second pause)"},
      {"timeMs": 4500, "action": "Hold final state"}
    ]
  }
]
\`\`\`

> **Phase 4 v3:** \`composition\` is always "SOLO" in simplified output.
> \`sources\` is an array with one entry (slot="primary"). Older flat-schema
> JSON is still accepted by the parser for backward compatibility.

---

## QUALITY CHECKLIST

☐ Exactly ${targetScenes} scenes
☐ Total durationMs = ${durationMs}
☐ Each scene has durationMs, wordCount, pauseCount
☐ Each scene has animationCues array
☐ No time gaps between scenes
☐ Sync formula verified for each scene
☐ JSON is valid

Now simplify the storyboard:`;
};

// Helper function for word counting
function countWordsInText(text) {
  if (!text) return 0;
  return text.split(/\s+/).filter((w) => w && w !== "...").length;
}

// ============================================================================
// SCRIPT PROMPT - Unified for all pillars
// ============================================================================

// ============================================================================
// DATE CONTEXT BUILDER - Shared across Script + Storyboard prompts
// ============================================================================

/**
 * Builds a date context block for injection into script/storyboard prompts.
 * Tells Claude the posting date so it can make content feel timely.
 *
 * @param {string|null} postingDate - ISO date string (YYYY-MM-DD) from Brief
 * @param {string} pillarId - Content pillar, used for pillar-specific guidance
 */
export const buildDateContext = (postingDate, pillarId = "") => {
  if (!postingDate) return "";

  const date = new Date(postingDate + "T00:00:00");
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const daysUntil = Math.ceil((date - today) / (1000 * 60 * 60 * 24));

  const formattedDate = date.toLocaleDateString("en-IN", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });

  const dayOfWeek = date.toLocaleDateString("en-IN", { weekday: "long" });
  const monthName = date.toLocaleDateString("en-IN", { month: "long" });

  const urgencyLabel =
    daysUntil === 0
      ? "📢 POSTING TODAY"
      : daysUntil === 1
      ? "⚡ POSTING TOMORROW"
      : daysUntil <= 3
      ? `🔥 POSTING IN ${daysUntil} DAYS`
      : daysUntil <= 7
      ? `⏰ POSTING IN ${daysUntil} DAYS (This ${dayOfWeek})`
      : `📆 POSTING IN ${daysUntil} DAYS`;

  // Pillar-specific date usage guidance
  const pillarGuidance = {
    "market-pulse": `
**For Market Pulse:** The date is CRITICAL.
- Reference today's/this week's gold rates in voiceover
- Include date as a visible text overlay on the first or second scene
- Phrase like: "Aaj ${date.toLocaleDateString("en-IN", { day: "numeric", month: "short" })} ko..." or "Is hafte..."
- Viewers forward rate updates — the date confirms freshness
`,
    "festival-calendar": `
**For Festival Calendar:** Build urgency around the posting date.
- Calculate days to the upcoming festival and use in script ("Sirf X din baaki hain...")
- First scene can show a countdown visual
- Create FOMO — "Abhi shopping start karo, kyunki..."
`,
    "jeweler-insights": `
**For Jeweler Insights:** Use the date for seasonal business context.
- Reference current business season (wedding season, festive prep, lean period)
- If month is relevant (e.g., October = Navratri/Dussehra), tie insights to it
`,
    "gold-gyan": `
**For Gold Gyan:** Keep date subtle but present.
- One reference to current market conditions if relevant ("Aajkal jab gold ₹X+ hai...")
- No need for explicit date overlay unless it's rate-sensitive content
`,
  };

  return `
═══════════════════════════════════════════════════════════════
📅 POSTING DATE — USE THIS TO MAKE CONTENT FEEL TIMELY
═══════════════════════════════════════════════════════════════

| Field | Value |
|-------|-------|
| Posting Date | ${formattedDate} |
| Day | ${dayOfWeek} |
| Month | ${monthName} |
| Days from Today | ${daysUntil === 0 ? "TODAY" : daysUntil === 1 ? "Tomorrow" : `${daysUntil} days`} |
| Urgency | ${urgencyLabel} |

${pillarGuidance[pillarId] || `
**General date guidance:**
- Reference the posting date/season naturally in voiceover where it adds freshness
- Avoid sounding like evergreen content if this is time-sensitive
- A date overlay on scene 1 or 2 signals recency to viewers
`}

⚠️ MANDATORY for Script:
- Weave in at least ONE natural date/time reference in the voiceover
  e.g., "Aaj ${date.toLocaleDateString("en-IN", { day: "numeric", month: "short" })} ko..." / "Is ${dayOfWeek} ko..." / "This ${monthName}..."
- Do NOT just say "aaj" with no context — use the actual date or day name

⚠️ MANDATORY for Storyboard:
- Include a DATE OVERLAY on scene 1 or scene 2 for time-sensitive pillars
  (Market Pulse, Festival Calendar, Market analysis)
- For evergreen pillars (Karigar Stories, Gold Gyan basics), date overlay is optional
  but the voiceover must still reference the time period
═══════════════════════════════════════════════════════════════
`;
};

export const getScriptPrompt = (project) => {
  const pillar = project.pillar || project.research?.pillar || "promotional";
  const pillarInfo = getPillarById(pillar);
  const dateContext = buildDateContext(project.postingDate || null, pillar);

  // Phase 10.2 — Hook System. When the piece has a committed hook
  // (set by ScriptStep from scenes[0].text when isHook=true), inject a
  // dedicated block at the top of the prompt that:
  //   1. Tells the AI what the hook says.
  //   2. Instructs it NOT to repeat the hook in the body.
  //   3. Asks it to begin where the hook leaves off.
  // The block is appended to whatever script-template branch this
  // function returns below.
  const hookText =
    typeof project.committedHookText === "string" && project.committedHookText.trim()
      ? project.committedHookText.trim()
      : null;
  const hookContextBlock = hookText
    ? `\n\n## HOOK CONTEXT (Phase 10.2)\n\nThe video already has a HOOK that runs in the first ~3 seconds. The hook is:\n\n> "${hookText}"\n\nCRITICAL INSTRUCTIONS FOR YOUR SCRIPT:\n- DO NOT repeat the hook text. The hook is a separate scene that already plays first.\n- Begin your script where the hook LEAVES OFF — the body picks up immediately after the hook resolves.\n- Treat the hook as already-delivered context. Don't re-introduce yourself, don't re-greet the viewer, don't re-state the topic.\n- Your first line of voiceover should be the natural CONTINUATION of the hook, not a restart.\n- Do not use the same opening words or rhythm as the hook.\n\n---\n`
    : "";

  // Handle legacy project format
  if (!project.topic && !project.name && project.hook) {
    // Legacy promotional format
    return `# PROMOTIONAL VIDEO SCRIPT${hookContextBlock}

## YOUR ROLE
You are a marketing scriptwriter creating compelling video content that converts viewers into customers.

---

## BRAND CONTEXT
${getContextBlock()}

---

## VIDEO SPECIFICATIONS

| Property | Value |
|----------|-------|
| Title | ${project.name || "Video"} |
| Hook | "${project.hook}" |
| Format | ${project.format} |
| Duration | ${project.duration} seconds |
| Platform | ${project.platform} |
| Feature | ${project.feature || "General"} |
| Target Segment | ${project.targetSegment || "All jewelers"} |
${project.postingDate ? `| Posting Date | ${project.postingDate} |` : ""}

---
${dateContext ? dateContext : ""}
${HINGLISH_GUIDE}
---

## SCRIPT STRUCTURE

| Section | Duration | Purpose |
|---------|----------|---------|
| Hook | 3s | "${project.hook}" |
| Problem | 8s | Agitate - make them feel the pain |
| Solution | Main | Show how YourBrand solves this |
| Social Proof | 5s | Quick testimonial/stat |
| CTA | 5s | Clear call to action |

---

## OUTPUT FORMAT (STRICT)

### 1. SCRIPT TABLE

| TIME | VISUAL | VOICEOVER | TEXT_OVERLAY |
|------|--------|-----------|--------------|
| 0-3s | [Scene description] | "Exact voiceover in quotes" | ON-SCREEN TEXT |
| 3-8s | [Scene description] | "More dialogue with... pauses" | MORE TEXT |
| ... | ... | ... | ... |

**CRITICAL:** 
- VOICEOVER column MUST have text in "quotes"
- Include "..." for pauses (each = 0.3s)
- Each row = one scene with clear timing

### 2. VOICEOVER ONLY
\`\`\`
[Clean voiceover text for TTS/recording]
[Include "..." for pauses]
[~${Math.round(project.duration * 2.5)} words total]
\`\`\`

### 3. KEY POINTS
- [Main takeaway 1]
- [Main takeaway 2]
- [Main takeaway 3]

### 4. MUSIC SUGGESTION
- Mood: [upbeat/dramatic/inspirational]
- Genre: [Bollywood/Corporate/Electronic]
- Energy: [high/medium/low]

### 5. STORYBOARD HINTS
\`\`\`json
{
  "totalDuration": ${project.duration},
  "estimatedScenes": [number],
  "suggestedAssetMix": {
    "CSS-ANIMATION": [percent],
    "AI-IMAGE": [percent],
    "SCREEN-RECORD": [percent]
  }
}
\`\`\`

---

## QUALITY CHECKLIST

☐ Total duration = exactly ${project.duration} seconds
☐ Hook grabs attention in first 2 seconds
☐ Pain point is clearly addressed
☐ Solution is specific (not generic)
☐ CTA is clear and actionable
☐ Hinglish sounds natural, not forced
☐ Voiceover word count ≈ ${Math.round(project.duration * 2.5)} words

Now create the script:`;
  }

  // Use pillar-based script generation
  const promotionStrategy =
    project.featurePromotionStrategy ||
    project.research?.featurePromotionStrategy ||
    "none";
  const featuresToPromote =
    project.featuresToPromote || project.research?.suggestedFeatures || [];

  const structureGuide =
    promotionStrategy === "none"
      ? `| Section | Duration | Purpose |
|---------|----------|---------|
| Hook | 3-5s | Surprising fact or question that stops the scroll |
| Education | Main | Clear explanation with relatable examples |
| Key Insight | 10-15s | The "aha moment" - unique perspective |
| Takeaway | 5-10s | Actionable tip they can use today |
| Closing | 3s | "${pillarInfo.cta}" |`
      : promotionStrategy === "soft"
      ? `| Section | Duration | Purpose |
|---------|----------|---------|
| Hook | 3-5s | Relatable problem or question |
| Value Content | Main | Educational, genuinely helpful |
| Transition | 5s | Natural bridge (not salesy) |
| Soft Mention | 5-10s | How YourBrand helps (subtle) |
| Closing | 3s | "${pillarInfo.cta}" |`
      : `| Section | Duration | Purpose |
|---------|----------|---------|
| Hook | 3s | Pain point statement |
| Problem | 8s | Agitate - make them feel it |
| Solution Intro | 5s | "But what if..." |
| YourBrand Demo | Main | Show feature solving problem |
| CTA | 5s | Clear call to action |`;

  return `# ${pillarInfo.name.toUpperCase()} SCRIPT GENERATOR${hookContextBlock}

## YOUR ROLE
You are a content scriptwriter creating value-first video content for the Indian jewelry industry. Your goal is to educate and build trust, ${
    promotionStrategy === "none"
      ? "without any product promotion"
      : promotionStrategy === "soft"
      ? "with subtle product mentions"
      : "while demonstrating the product"
  }.

---

## BRAND CONTEXT
${getContextBlock()}

---

## CONTENT SPECIFICATIONS

| Property | Value |
|----------|-------|
| Content Pillar | ${pillarInfo.name} |
| Pillar Tagline | "${pillarInfo.tagline}" |
| Topic | ${project.topic || project.name} |
| Format | ${project.format} |
| Duration | ${project.duration} seconds |
| Platform | ${project.platform} |
| Tone | ${project.tone || "educational"} |
| Language | Hinglish (Hindi words in Roman script) |
${project.postingDate ? `| Posting Date | ${project.postingDate} |` : ""}

---
${dateContext ? dateContext : ""}
---

## PROMOTION STRATEGY: ${promotionStrategy.toUpperCase()}

${
  promotionStrategy === "none"
    ? `⚠️ **PURE VALUE** - This is educational content. NO product mentions, NO features, NO sales. Build trust through genuine helpfulness. The only branding is the closing tagline.`
    : promotionStrategy === "soft"
    ? `⚠️ **SOFT MENTION** - Lead with value. Product mention should feel like a natural "by the way" at the end, not the focus. 80% value, 20% mention.`
    : `⚠️ **DIRECT PROMOTION** - This is promotional content. Clear problem → solution → YourBrand CTA flow. Make the product the hero.`
}

${
  promotionStrategy !== "none" && featuresToPromote.length > 0
    ? `**Features to Weave In:**
${featuresToPromote.map((f) => `- ${f}`).join("\n")}`
    : ""
}

---

## SCRIPT STRUCTURE

${structureGuide}

---
${HINGLISH_GUIDE}
---

## OUTPUT FORMAT (STRICT)

### 1. SCRIPT TABLE

| TIME | VISUAL | VOICEOVER | TEXT_OVERLAY |
|------|--------|-----------|--------------|
| 0-3s | [Scene description] | "Exact voiceover in quotes" | ON-SCREEN TEXT |
| 3-8s | [Scene description] | "More dialogue with... pauses" | MORE TEXT |
| ... | ... | ... | ... |

**CRITICAL:** 
- VOICEOVER column MUST have text in "quotes"
- Include "..." for pauses between phrases (each = 0.3s pause)
- Each row = one scene with clear timing
- Total rows should cover full ${project.duration} seconds

### 2. VOICEOVER ONLY
\`\`\`
[Clean voiceover for TTS/recording]
[Include "..." for pauses]
[~${Math.round(project.duration * 2.5)} words total]
\`\`\`

### 3. KEY POINTS
- [Main takeaway 1]
- [Main takeaway 2]
- [Main takeaway 3]

### 4. MUSIC MOOD
- Style: [Traditional/Modern/Fusion]
- Energy: [Calm/Medium/Upbeat]
- Instruments: [Suggestions]

### 5. STORYBOARD HINTS
\`\`\`json
{
  "totalDuration": ${project.duration},
  "estimatedScenes": [number based on script sections],
  "suggestedAssetMix": {
    "CSS-ANIMATION": [percent - good for text, stats, data],
    "AI-IMAGE": [percent - good for emotional scenes],
    "STATIC-GRAPHIC": [percent - good for infographics]
  },
  "keyVisualMoments": [
    {"time": "0-3s", "type": "hook", "hint": "[visual hint]"},
    {"time": "...", "type": "...", "hint": "..."}
  ]
}
\`\`\`

---

## QUALITY CHECKLIST

☐ Duration = exactly ${project.duration} seconds
☐ Hook is scroll-stopping
☐ Content provides genuine value
☐ ${
    promotionStrategy === "none"
      ? "NO product mentions"
      : promotionStrategy === "soft"
      ? "Product mention feels natural, not forced"
      : "Product is clearly demonstrated"
  }
☐ Hinglish sounds natural
☐ Voiceover ≈ ${Math.round(project.duration * 2.5)} words
☐ Ends with "${pillarInfo.cta}"
☐ VOICEOVER column has text in "quotes"

Now create the script:`;
};

// ============================================================================
// HELPER: Get prompt by pillar
// ============================================================================

export const getIdeationPromptByPillar = (pillarId, researchData = {}, usedHistory = null) => {
  const {
    topics = [],
    promotionStrategy = "none",
    features = [],
    additionalContext = "",
    targetAudience = "",
    researchNotes = "",
    purpose = "",
    researchType = "",
  } = researchData;

  const pillarInfo = getPillarById(pillarId);

  // Build comprehensive research context
  let researchContext = "";

  // If we have Claude's research notes, USE THEM!
  if (researchNotes && researchNotes.trim().length > 100) {
    researchContext = `
═══════════════════════════════════════════════════════════════
📋 YOUR RESEARCH FINDINGS - USE THESE TO GENERATE IDEAS
═══════════════════════════════════════════════════════════════

${researchNotes}

═══════════════════════════════════════════════════════════════
⚠️ IMPORTANT: Each idea MUST include a "Research Connection" field
that directly references specific findings from above.

Example:
**Research Connection:** Based on trending topic #3 about BIS hallmarking
updates and the audience question about verification processes.
═══════════════════════════════════════════════════════════════
`;
  }

  // Build context from research parameters
  const contextParts = [];

  if (purpose) {
    const purposeLabels = {
      "value-content": "🎓 Pure Value Content (no promotion)",
      "value-with-mention": "💡 Value + Soft YourBrand Mention",
      promotional: "📢 Direct Promotional Content",
      "feature-specific": "⚡ Feature Spotlight Content",
    };
    contextParts.push(`Content Purpose: ${purposeLabels[purpose] || purpose}`);
  }

  if (targetAudience) {
    contextParts.push(`Target Audience: ${targetAudience}`);
  }

  if (researchType) {
    const typeLabels = {
      "trending-jewelry": "📈 Trending in Jewelry Industry",
      "unique-unexplored": "💎 Unique & Unexplored Topics",
      "business-growth": "🏪 Business & Growth (Non-Jewelry)",
      "pain-points": "🎯 Pain Points Jewelers Face",
      "specific-topic": "🔍 Specific Topic Research",
    };
    contextParts.push(
      `Research Focus: ${typeLabels[researchType] || researchType}`
    );
  }

  if (topics.length > 0) {
    contextParts.push(
      `Specific Topics to Cover:\n${topics.map((t) => `   • ${t}`).join("\n")}`
    );
  }

  if (promotionStrategy !== "none" && features.length > 0) {
    contextParts.push(
      `Features to Mention (${
        promotionStrategy === "soft" ? "subtly" : "directly"
      }):\n${features.map((f) => `   • ${f}`).join("\n")}`
    );
  }

  if (additionalContext) {
    contextParts.push(`Additional Context: ${additionalContext}`);
  }

  const parametersContext =
    contextParts.length > 0
      ? `
RESEARCH PARAMETERS:
${contextParts.join("\n")}
`
      : "";

  // Get base prompt for pillar
  let basePrompt;
  switch (pillarId) {
    case "gold-gyan":
      basePrompt = getGoldGyanIdeationPrompt();
      break;
    case "jeweler-insights":
      basePrompt = getJewelerInsightsIdeationPrompt();
      break;
    case "karigar-stories":
      basePrompt = getKarigarStoriesIdeationPrompt();
      break;
    case "tech-tuesdays":
      basePrompt = getTechTuesdaysIdeationPrompt();
      break;
    case "promotional":
      basePrompt = getPromotionalIdeationPrompt();
      break;
    default:
      basePrompt = getGoldGyanIdeationPrompt();
  }

  // Combine everything
  const avoidBlock = buildAvoidBlock(usedHistory);

  if (researchContext || parametersContext || avoidBlock) {
    return `${avoidBlock}${researchContext}${parametersContext}

BASED ON THE ABOVE RESEARCH, generate content ideas for:

📁 CONTENT PILLAR: ${pillarInfo.icon} ${pillarInfo.name}
📝 TAGLINE: "${pillarInfo.tagline}"
🎯 CTA STYLE: "${pillarInfo.cta}"

${basePrompt}

IMPORTANT: 
- Use insights from the research findings above to create highly relevant, timely ideas
- Each idea should connect to something discovered in the research
- ${
      promotionStrategy === "none"
        ? "Keep this pure value content - NO product promotion"
        : promotionStrategy === "soft"
        ? "Include a natural, non-salesy YourBrand mention at the end"
        : "Make YourBrand features central to solving the problem"
    }
- EVERY idea MUST have a "Research Connection" field filled in
- EVERY hook MUST use one of the Viral Hook Formula patterns`;
  }

  return basePrompt;
};

export const getScriptPromptByPillar = (pillarId, params) => {
  switch (pillarId) {
    case "gold-gyan":
      return getGoldGyanScriptPrompt(
        params.topic,
        params.format,
        params.duration
      );
    case "jeweler-insights":
      return getJewelerInsightsScriptPrompt(
        params.topic,
        params.format,
        params.duration
      );
    case "karigar-stories":
      return getKarigarStoriesScriptPrompt(
        params.craft,
        params.region,
        params.angle
      );
    case "tech-tuesdays":
      return getTechTuesdaysScriptPrompt(params.topic, params.skillLevel);
    default:
      return null;
  }
};

// ============================================================================
// CSS ANIMATION PROMPT
// ============================================================================

export const getCSSAnimationPrompt = (scene, colors) => {
  const duration = scene.durationMs ? scene.durationMs / 1000 : 5;
  const durationMs = scene.durationMs || duration * 1000;
  const audioSync = scene.audioSync || "";

  // Calculate phrase timings
  const phrases = [];
  if (audioSync) {
    const MS_PER_WORD = 400;
    const PAUSE_MS = 300;
    const rawPhrases = audioSync.split(/\s*\.\.\.\s*/);
    let currentTime = 0;

    rawPhrases.forEach((phrase, index) => {
      if (!phrase.trim()) return;
      const words = phrase
        .trim()
        .split(/\s+/)
        .filter((w) => w);
      const wordCount = words.length;
      const phraseDuration = wordCount * MS_PER_WORD;

      phrases.push({
        phase: index + 1,
        startMs: currentTime,
        text: phrase.trim().substring(0, 30),
      });

      currentTime += phraseDuration + PAUSE_MS;
    });
  }

  return `${getContextBlock()}

CREATE A REACT COMPONENT FOR VIDEO ANIMATION

SCENE: ${scene.description}
DETAILS: ${scene.assetDetails || scene.description}
DURATION: ${scene.time} (${durationMs}ms total)
TEXT OVERLAY: ${scene.textOverlay || "None"}

${
  audioSync
    ? `VOICEOVER SYNC:
Audio: "${audioSync}"
Phase Timings:
${phrases
  .map((t) => `- Phase ${t.phase} at ${t.startMs}ms: "${t.text}..."`)
  .join("\n")}
`
    : ""
}

SPECIFICATIONS:
- Size: 1080x1920 pixels (9:16 vertical video)
- Background: ${colors.dark} (dark)
- Primary Color: ${colors.primary} (teal)
- Accent Color: ${colors.accent} (gold)
- Text Color: ${colors.light} (light)

REQUIREMENTS:
1. Self-contained React functional component
2. All styles inline using style={{}} objects
3. Animation auto-plays on mount using useEffect and useState
4. Professional, premium design matching jewelry industry
5. Smooth CSS animations via <style>{animationStyles}</style>
6. Large text, readable on mobile
7. Use only React hooks - no external libraries
8. Must have "export default ComponentName" at the end
9. Timer cleanup in useEffect return functions

⚠️ STRUCTURED CODE ARCHITECTURE (IMPORTANT FOR EDITABILITY):
The component MUST follow this layered structure so individual parts can be edited after generation:

\`\`\`javascript
// === THEME VARIABLES (easily editable) ===
const THEME = {
  bg: '${colors.dark}',
  primary: '${colors.primary}',
  accent: '${colors.accent}',
  text: '${colors.light}',
  fontMain: "'Georgia', serif",
  fontAccent: "'Arial', sans-serif",
};

// === TEXT CONTENT (easily editable) ===
const CONTENT = {
  title: "Your Title Here",
  subtitle: "Your Subtitle",
  body: "Body text content",
  // ... all text in one place
};

// === ANIMATION TIMINGS (easily editable) ===
const TIMINGS = {
  phase1: 0,
  phase2: 2000,
  // ... all timings in one place
};
\`\`\`

Structure the JSX in clear layers:
- Layer 1: Background layer (use THEME.bg, can be made transparent via CSS override)
- Layer 2: Decorative elements (shapes, gradients, particles)  
- Layer 3: Main content (text, icons, key visuals)
- Layer 4: Overlay effects (glow, shimmer, transitions)

⚠️ CRITICAL BACKGROUND RULES (for editability):
The outermost container div MUST have className="scene-container".
The background layer MUST have className="scene-bg".
This allows the editor to override backgrounds via CSS class selectors.

Example structure:
\`\`\`jsx
{/* Outermost container - MUST have className="scene-container" */}
<div className="scene-container" style={{
  position: 'relative',
  width: '100%',
  height: '100%',
  backgroundColor: THEME.bg,  /* This gets overridden by editor */
  overflow: 'hidden',
  fontFamily: THEME.fontMain,
  color: THEME.text,
}}>
  {/* Background layer - MUST have className="scene-bg" */}
  <div className="scene-bg" style={{
    position: 'absolute',
    inset: 0,
    background: 'radial-gradient(...)',  /* This gets overridden by editor */
    zIndex: 1,
  }} />

  {/* Decorative elements */}
  <div className="scene-decorations" style={{ position: 'absolute', inset: 0, zIndex: 2 }}>
    {/* particles, shapes, etc */}
  </div>

  {/* Main content - this stays visible even when background is stripped */}
  <div className="scene-content" style={{ position: 'relative', zIndex: 10 }}>
    {/* text, icons, key visuals */}
  </div>

  {/* Overlay effects */}
  <div className="scene-overlay" style={{ position: 'absolute', inset: 0, zIndex: 20, pointerEvents: 'none' }}>
    {/* glow, vignette, shimmer */}
  </div>
</div>
\`\`\`

IMPORTANT: The scene-content layer should have a HIGHER zIndex than scene-bg so that when
the background is made transparent (for background video/image), the content remains visible
on top of the media layer.

RUNTIME ENVIRONMENT:
- Runs in iframe with React 18 via CDN
- All imports are stripped - hooks available from global React
- No npm packages (framer-motion, GSAP, etc.)
- No external images - use SVG or CSS gradients
- No fetch/async - use only local state

⚠️ IMPORTANT - DO NOT INCLUDE:
- NO header bars or footer bars (added by branding system)
- NO ending/outro animations (handled by branding layer)
- NO logo overlays or watermarks (added via branding overlay)
- NO "Powered by YourBrand" text or similar footers
- Focus ONLY on the scene content itself

ANIMATION PATTERN:
\`\`\`javascript
const [phase, setPhase] = useState(0);

useEffect(() => {
${
  phrases
    .map(
      (t) =>
        `  const timer${t.phase} = setTimeout(() => setPhase(${t.phase}), ${t.startMs});`
    )
    .join("\n") ||
  "  const timer1 = setTimeout(() => setPhase(1), 0);\n  const timer2 = setTimeout(() => setPhase(2), 2000);"
}
  return () => {
${
  phrases.map((t) => `    clearTimeout(timer${t.phase});`).join("\n") ||
  "    clearTimeout(timer1);\n    clearTimeout(timer2);"
}
  };
}, []);
\`\`\`

OUTPUT: Complete React component code only. Scene content only, no branding elements. Follow the structured architecture above.

⚠️ CRITICAL OUTPUT CONSTRAINT: Your ENTIRE code output must be UNDER 150 lines. Be concise — avoid verbose comments, keep data arrays to 3-5 items max, use compact style objects. If the scene is complex, simplify the visual approach rather than generating long code.`;
};

// ============================================================================
// AI IMAGE PROMPT
// ============================================================================

export const getImagePrompt = (scene) => {
  const audioSync = scene.audioSync || "";
  const duration = scene.time || "";

  return `# AI IMAGE PROMPT GENERATOR

## YOUR ROLE
You are an expert at crafting prompts for AI image generators. Create optimized prompts that capture the exact emotional moment described in the scene.

---

## SCENE REQUIREMENTS

| Property | Value |
|----------|-------|
| Visual Description | ${scene.description} |
| Detailed Instructions | ${scene.assetDetails || scene.description} |
| Scene Duration | ${duration} |

---

## 🎙️ AUDIO CONTEXT (Match this mood!)

**Voiceover during this scene:**
"${audioSync || "No voiceover specified"}"

The image should capture the emotional moment when these words are spoken.

---

## BRAND CONTEXT

| Property | Value |
|----------|-------|
| Brand | YourBrand (Jewelry Management Software) |
| Setting | Indian jewelry retail |
| Style | Professional, warm, aspirational |
| Aspect Ratio | 9:16 (vertical/portrait) |
| Color Hints | Teal #004643, Gold #D4AF37, Dark #0A0A0A |

---

## OUTPUT FORMAT

Generate THREE separate prompts optimized for each platform:

### 🎨 DALL-E 3 PROMPT

\`\`\`
[Your detailed prompt here], professional photography, vertical 9:16 aspect ratio, [lighting style], [mood]
\`\`\`

### 🌟 MIDJOURNEY PROMPT

\`\`\`
[subject], [setting], [details], [lighting], [style keywords] --ar 9:16 --v 6 --style raw
\`\`\`

### ✨ IDEOGRAM PROMPT

\`\`\`
[Your prompt here], vertical portrait composition, professional quality
\`\`\`

---

## GUIDELINES

1. **Indian Context**: Include Indian elements - attire, jewelry styles, store settings
2. **Jewelry Focus**: Show jewelry prominently but tastefully
3. **No Text in Image**: Unless specifically required
4. **Warm Lighting**: Prefer warm, golden lighting
5. **Clean Backgrounds**: Avoid cluttered backgrounds
6. **Mood Match**: Image emotion should match voiceover tone

Now generate the three prompts:`;
};

// ============================================================================
// VOICEOVER PROMPT
// ============================================================================

export const getVoiceoverPrompt = (script) => `# VOICEOVER TEXT EXTRACTOR

## YOUR ROLE
You are an audio engineer preparing script text for text-to-speech recording.

---

## INPUT SCRIPT

\`\`\`
${script}
\`\`\`

---

## TASKS

1. **Extract** only the spoken voiceover text (remove visual descriptions, timecodes)
2. **Add Pauses** for natural rhythm:
   - \`...\` = short pause (0.3-0.5s)
   - \`[PAUSE]\` = medium pause (0.7-1s)
   - \`[LONG PAUSE]\` = long pause (1.5-2s)
3. **Mark Tone Shifts** where needed:
   - \`[ENERGETIC]\` - excited, upbeat
   - \`[CALM]\` - slower, reassuring
   - \`[SERIOUS]\` - authoritative
   - \`[CURIOUS]\` - questioning tone

---

## OUTPUT FORMAT

### 1. CLEAN VOICEOVER TEXT
\`\`\`
[Ready to paste into ElevenLabs or any TTS]
[Include all pauses and tone markers]
\`\`\`

### 2. PRONUNCIATION GUIDE
| Word | Pronunciation | Notes |
|------|---------------|-------|
| [Hindi word] | [phonetic] | [context] |

### 3. TTS SETTINGS

**For ElevenLabs:**
- Voice: Adam or Bill (best for Hinglish)
- Model: eleven_multilingual_v2
- Stability: 0.50-0.65
- Similarity: 0.75
- Style: 0.30-0.45

### 4. WORD COUNT CHECK
- Total words: [X]
- Estimated duration: [X seconds] (at 2.5 words/sec)

Now extract the voiceover:`;

// ============================================================================
// SYNC UTILITIES - Export for use in components
// ============================================================================

export const calculateSyncTiming = (audioSync) => {
  if (!audioSync)
    return { wordCount: 0, pauseCount: 0, expectedMs: 0, expectedSeconds: 0 };

  const MS_PER_WORD = 400;
  const PAUSE_MS = 300;

  const words = audioSync
    .split(/\s+/)
    .filter((w) => w && w !== "..." && w !== "…");
  const pauses = audioSync.match(/\.{3}|…/g) || [];

  const wordCount = words.length;
  const pauseCount = pauses.length;
  const expectedMs = wordCount * MS_PER_WORD + pauseCount * PAUSE_MS;

  return {
    wordCount,
    pauseCount,
    expectedMs,
    expectedSeconds: expectedMs / 1000,
  };
};

export const parseSceneTime = (timeStr) => {
  if (!timeStr) return { startMs: 0, endMs: 5000, durationMs: 5000 };

  // Phase 9.5 (expanded) — decimal-safe. Matches src/utils/parsers.js.
  const match = timeStr.match(/([\d.]+)\s*-\s*([\d.]+)/);
  if (match) {
    const startMs = parseFloat(match[1]) * 1000;
    const endMs = parseFloat(match[2]) * 1000;
    return { startMs, endMs, durationMs: endMs - startMs };
  }
  return { startMs: 0, endMs: 5000, durationMs: 5000 };
};

export const getPhraseTimeline = (audioSync, durationMs) => {
  if (!audioSync) return [];

  const MS_PER_WORD = 400;
  const PAUSE_MS = 300;

  const rawPhrases = audioSync.split(/\s*\.{3}\s*|\s*…\s*/);
  const phrases = [];
  let currentTime = 0;

  rawPhrases.forEach((phrase, index) => {
    if (!phrase.trim()) return;

    const words = phrase
      .trim()
      .split(/\s+/)
      .filter((w) => w);
    const wordCount = words.length;
    const phraseDuration = wordCount * MS_PER_WORD;

    phrases.push({
      index: index + 1,
      text: phrase.trim(),
      wordCount,
      startMs: currentTime,
      endMs: currentTime + phraseDuration,
    });

    currentTime += phraseDuration + PAUSE_MS;
  });

  // Scale to fit exact duration if needed
  const calculatedTotal = currentTime - PAUSE_MS;
  if (calculatedTotal > 0 && durationMs > 0) {
    const scale = durationMs / calculatedTotal;
    phrases.forEach((p) => {
      p.startMs = Math.round(p.startMs * scale);
      p.endMs = Math.round(p.endMs * scale);
    });
  }

  return phrases;
};

export const validateSceneSync = (scene) => {
  const { expectedMs } = calculateSyncTiming(scene.audioSync);
  const { durationMs } = parseSceneTime(scene.time);
  const actualMs = scene.durationMs || durationMs;
  const difference = Math.abs(expectedMs - actualMs);

  const isValid = difference <= 500;

  let suggestion = null;
  if (!isValid) {
    if (expectedMs > actualMs) {
      suggestion = `Scene too short. Add ${
        Math.round(((expectedMs - actualMs) / 1000) * 10) / 10
      }s or reduce ${Math.ceil((expectedMs - actualMs) / 400)} words.`;
    } else {
      suggestion = `Scene too long. Remove ${
        Math.round(((actualMs - expectedMs) / 1000) * 10) / 10
      }s or add ${Math.ceil((actualMs - expectedMs) / 400)} words.`;
    }
  }

  return {
    isValid,
    expectedMs,
    actualMs,
    difference,
    suggestion,
  };
};

export const formatMs = (ms) => {
  if (ms < 1000) return `${ms}ms`;
  if (ms < 60000) return `${(ms / 1000).toFixed(1)}s`;
  const mins = Math.floor(ms / 60000);
  const secs = Math.round((ms % 60000) / 1000);
  return `${mins}:${secs.toString().padStart(2, "0")}`;
};

// ============================================================================
// MARKET PULSE PROMPTS
// ============================================================================

export const getMarketPulseDailyPrompt = (
  goldRate,
  silverRate,
  date
) => `# MARKET PULSE: DAILY RATE UPDATE

## YOUR ROLE
You are a market analyst creating quick, daily gold rate updates for jewelers.

---

## TODAY'S DATA

| Metal | Rate | Unit |
|-------|------|------|
| Gold (24K) | ₹${goldRate} | per 10g |
| Silver | ₹${silverRate} | per kg |
| Date | ${date} | |

---

## OUTPUT FORMAT

### 1. INSTAGRAM STORY
\`\`\`
[Visual design instructions]
[Text to display]
\`\`\`

### 2. WHATSAPP STATUS
\`\`\`
[Plain text for forwarding]
\`\`\`

### 3. VOICEOVER (15 seconds)
\`\`\`
[Script for video version]
\`\`\`

Now create today's update:`;

export const getMarketPulseWeeklyPrompt = (
  weekData
) => `# MARKET PULSE: WEEKLY ANALYSIS

## YOUR ROLE
You are a market analyst creating weekly gold market analysis for jewelry business owners.

---

## WEEK DATA
\`\`\`json
${JSON.stringify(weekData, null, 2)}
\`\`\`

---

## OUTPUT FORMAT

### 1. SCRIPT TABLE

| TIME | VISUAL | VOICEOVER | KEY_POINT |
|------|--------|-----------|-----------|
| ... | ... | ... | ... |

### 2. KEY INSIGHTS
- [Insight 1]
- [Insight 2]
- [Insight 3]

### 3. NEXT WEEK OUTLOOK
[Brief prediction]

Now create the weekly analysis:`;

// ============================================================================
// FESTIVAL CALENDAR PROMPT
// ============================================================================

export const getFestivalCalendarPrompt = (
  festival,
  daysUntil
) => `# FESTIVAL CALENDAR: ${festival.toUpperCase()}

## YOUR ROLE
You are a content creator helping jewelers prepare for ${festival}.

---

## FESTIVAL DETAILS

| Property | Value |
|----------|-------|
| Festival | ${festival} |
| Days Until | ${daysUntil} |
| Gold Relevance | High - traditional gold buying occasion |

---
${HINGLISH_GUIDE}
---

## OUTPUT FORMAT

### 1. BUYING GUIDE SCRIPT
[60-90 second script about jewelry for this festival]

### 2. CHECKLIST
\`\`\`
📋 ${festival.toUpperCase()} JEWELRY CHECKLIST
☐ [Item 1]
☐ [Item 2]
...
\`\`\`

### 3. SOCIAL MEDIA POSTS
[3 ready-to-use posts]

Now create the festival content:`;

// ============================================================================
// WEDDING GUIDE PROMPT
// ============================================================================

export const getWeddingGuidePrompt = (
  weddingType,
  budget
) => `# WEDDING JEWELRY GUIDE: ${weddingType.toUpperCase()}

## YOUR ROLE
You are a bridal jewelry consultant creating comprehensive wedding guides.

---

## SPECIFICATIONS

| Property | Value |
|----------|-------|
| Wedding Type | ${weddingType} |
| Budget Range | ${budget} |
| Format | Long-form + Carousel + Checklist |

---
${HINGLISH_GUIDE}
---

## OUTPUT FORMAT

### 1. LONG-FORM VIDEO SCRIPT (3-5 minutes)
[Complete script with timing]

### 2. INSTAGRAM CAROUSEL (10-12 slides)
[Slide-by-slide content]

### 3. PRINTABLE CHECKLIST
\`\`\`
📋 ${weddingType.toUpperCase()} BRIDAL JEWELRY CHECKLIST
...
\`\`\`

Now create the wedding guide:`;

// ============================================================================
// CONTENT CALENDAR PROMPT
// ============================================================================

export const getWeeklyCalendarPrompt = (
  weekNumber,
  specialEvents = []
) => `${getContextBlock()}

=== WEEKLY CONTENT CALENDAR ===

WEEK: ${weekNumber} of 2026
SPECIAL EVENTS: ${specialEvents.length > 0 ? specialEvents.join(", ") : "None"}

Generate a balanced weekly content plan using all 6 pillars:

| DAY | PILLAR | CONTENT TYPE | TOPIC IDEA | PLATFORM |
|-----|--------|--------------|------------|----------|
| Monday | Market Pulse | Weekly Analysis | Gold week recap | YT/IG |
| Tuesday | Tech Tuesdays | Tutorial | [Suggest] | YT/IG |
| Wednesday | Gold Gyan | Educational | [Suggest] | IG/WA |
| Thursday | Jeweler Insights | Strategy | [Suggest] | LI/YT |
| Friday | Karigar Stories | Profile | [Suggest] | IG/YT |
| Saturday | Festival Calendar | Guide | [Suggest] | IG/WA |
| Sunday | Community | Engagement | Poll/Question | IG |

DAILY (Every day):
- Morning gold rate update (Market Pulse)

${
  specialEvents.length > 0
    ? `
SPECIAL EVENT CONTENT:
Create additional content for: ${specialEvents.join(", ")}
`
    : ""
}

For each content piece, provide:
1. Specific topic (not just category)
2. Hook/title
3. Why it matters this week
4. Cross-posting strategy`;

// ============================================================================
// STATIC GRAPHIC PROMPT
// ============================================================================

export const getStaticGraphicPrompt = (
  content,
  type
) => `# STATIC GRAPHIC COMPONENT

## SPECIFICATIONS

| Property | Value |
|----------|-------|
| Type | ${type} |
| Content | ${content} |
| Size | 1080 × 1920 px |
| Background | ${BRAND.brand.colors.dark} |
| Primary | ${BRAND.brand.colors.primary} |
| Accent | ${BRAND.brand.colors.accent} |
| Text | ${BRAND.brand.colors.light} |

## OUTPUT

Return a complete React component that renders a static graphic.
No animations needed - just clean, professional layout.

\`\`\`javascript
import React from 'react';

export default function Scene() {
  return (
    <div style={{
      width: 1080, height: 1920,
      background: '${BRAND.brand.colors.dark}',
      // ... rest of styles
    }}>
      {/* Content here */}
    </div>
  );
}
\`\`\``;
