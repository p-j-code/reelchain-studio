// v0.37 — Cookbook template parse smoke.
//
// Repros the user-reported error:
//   parseV27Plan: Unknown template "chart_bar" — scene sc_mpe011f7_80j5o8
//
// Pre-fix: chart_bar (and every other v0.31.x cookbook template) was
// registered in SCENE_TEMPLATES but had no `case` in
// validateTemplateInputs's switch. The validator hit `default` and
// emitted "Unknown template" — formatPlanError then surfaced the
// misleading "AI's output got truncated" UI.
//
// Post-fix: validateTemplateInputs has cases for every cookbook
// template; parser accepts them, expandToScene runs, plan ships.
//
// Run with: tsx tests/v37_cookbook_template_parse.smoke.mjs

let failures = 0;
let passes = 0;
function pass(msg) {
  passes += 1;
  console.log(`PASS: ${msg}`);
}
function fail(msg) {
  failures += 1;
  console.error(`FAIL: ${msg}`);
}
function assertEq(name, actual, expected) {
  if (actual === expected) pass(name);
  else
    fail(
      `${name}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`,
    );
}
function assertTruthy(name, actual) {
  if (actual) pass(name);
  else fail(`${name}: expected truthy, got ${JSON.stringify(actual)}`);
}

const { parseV28Plan } = await import(
  "../packages/shared/src/data/compositionPlanParser.ts"
);

function makePlanJson(entries) {
  return `===COMPOSITION_PLAN_JSON===\n${JSON.stringify(entries, null, 2)}`;
}

// ════════════════════════════════════════════════════════════════
// § 1. The exact failing scene from the user's report
// ════════════════════════════════════════════════════════════════

console.log("\n── § 1. chart_bar repro (the failing scene) ──");

{
  const raw = makePlanJson([
    {
      sceneId: "sc_mpe011f7_80j5o8",
      template: "chart_bar",
      templateInputs: {
        chart: {
          tag: "GOLD IMPORT SOURCES",
          title: "WHO SUPPLIES INDIA",
          sub: "SWITZERLAND LEADS BY 2.5X",
          points: [
            { label: "SWZ", value: 40 },
            { label: "DUB", value: 16 },
            { label: "SAF", value: 10 },
          ],
          leaderIndex: 0,
        },
      },
      rationale: "Three-country share comparison.",
    },
  ]);
  let threw = null;
  let result = null;
  try {
    result = parseV28Plan(raw);
  } catch (err) {
    threw = err;
  }
  assertEq("chart_bar: parse did not throw", threw, null);
  assertTruthy("chart_bar: plan produced", result && result.plan?.length === 1);
  assertEq(
    "chart_bar: composition flows through expandToScene",
    result?.plan?.[0]?.composition,
    "solo",
  );
}

// ════════════════════════════════════════════════════════════════
// § 2. All 21 cookbook templates parse without "Unknown template"
// ════════════════════════════════════════════════════════════════

console.log("\n── § 2. All cookbook templates parse ──");

const COOKBOOK_TEMPLATES = [
  // P02
  { template: "bottom_panel_math", inputs: { tab: "FACT 01", title: "8 SAAL<br>4.7X", rows: [{ num: "₹2,800", lab: "2017" }] } },
  { template: "bottom_panel_bullets", inputs: { tab: "3 RULES", title: "HALLMARK<br>CHECK", bullets: ["BIS logo", "HUID scan", "Caratage"] } },
  // P03 contextual
  { template: "pip_master_news", inputs: { assetHint: "newspaper headline RBI gold loan" } },
  { template: "pip_master_festival", inputs: { assetHint: "diya marigold" } },
  { template: "pip_master_lifestyle", inputs: { assetHint: "gold pendant studio" } },
  // P04
  { template: "sidebyside_numbers", inputs: { leftPane: { tag: "PHYSICAL", num: "0%" }, rightPane: { tag: "SGB", num: "+2.5%", winner: true } } },
  { template: "sidebyside_proscons", inputs: { leftPane: { tag: "22K", bullets: ["soft"] }, rightPane: { tag: "18K", bullets: ["hard"] } } },
  // P05
  { template: "zstack_picks", inputs: { zstackPicks: { eyebrow: "BEST 3", picks: [{ brand: "TANISHQ" }, { brand: "MALABAR" }, { brand: "KALYAN" }] } } },
  { template: "zstack_calendar", inputs: { zstackCalendar: { eyebrow: "NEXT 3", events: [{ name: "DHANTERAS", date: "11 NOV" }, { name: "DIWALI", date: "12 NOV" }, { name: "AKSHAYA", date: "20 APR" }] } } },
  // P06
  { template: "phone_app", inputs: { phoneApp: { eyebrow: "DASH", title: "Gold Rate", rows: [{ icon: "₹", label: "22K", value: "₹66,400" }] } } },
  { template: "phone_chat", inputs: { phoneChat: { contactName: "Priya", messages: [{ sender: "them", text: "Hi" }, { sender: "me", text: "Hello" }, { sender: "them", text: "Bye" }] } } },
  // P07
  { template: "bill_drop", inputs: { bill: { title: "RECEIPT", items: [{ label: "Gold", value: "₹48,000" }], total: { label: "TOTAL", value: "₹55,373" } } } },
  { template: "doc_drop", inputs: { doc: { headline: "RBI tightens", paragraph: "Borrowers will pledge **33% more** ornament weight.", byline: "ET", date: "20 OCT" } } },
  // P08
  { template: "quote_self", inputs: { quote: { text: "Gold isn't an investment.", attribution: { name: "Prem", role: "Founder" } } } },
  { template: "quote_authority", inputs: { quote: { text: "Gold loans subject to LTV 75%.", attribution: { name: "RBI", role: "Circular 2024-25/87" } } } },
  // P09
  { template: "timeline_years", inputs: { timeline: { tag: "HISTORY", title: "TURNING POINTS", points: [{ label: "1947", sub: "INDEPENDENCE" }, { label: "1991", sub: "LIBERALIZATION" }, { label: "2025", sub: "DIGITAL" }] } } },
  { template: "timeline_process", inputs: { timeline: { tag: "HOW IT WORKS", title: "FLOW", points: [{ label: "DEPOSIT", sub: "pledge" }, { label: "MAKE", sub: "craft" }, { label: "DELIVER", sub: "ship" }] } } },
  // P10
  { template: "chart_line", inputs: { chart: { tag: "6 MONTHS", title: "RATE TREND", points: [{ label: "MAR", value: 50800 }, { label: "APR", value: 51400 }, { label: "MAY", value: 53600 }], leaderIndex: 2 } } },
  { template: "chart_bar", inputs: { chart: { tag: "Q3 SALES", title: "STORES", points: [{ label: "MUM", value: 35 }, { label: "BLR", value: 18 }, { label: "DEL", value: 12 }], leaderIndex: 0 } } },
  // P12
  { template: "solution_price", inputs: { solution: { tag: "START WITH", hero: "₹100", sub: "MONTHLY SIP" } } },
  { template: "solution_date", inputs: { solution: { tag: "MUHURAT", hero: "28 OCT", sub: "AKSHAYA TRITIYA" } } },
];

assertEq("cookbook count is 21", COOKBOOK_TEMPLATES.length, 21);

for (const { template, inputs } of COOKBOOK_TEMPLATES) {
  const raw = makePlanJson([
    {
      sceneId: `sc_${template}`,
      template,
      templateInputs: inputs,
      rationale: "smoke test",
    },
  ]);
  let threw = null;
  let plan = null;
  try {
    plan = parseV28Plan(raw).plan;
  } catch (err) {
    threw = err;
  }
  assertEq(`${template}: no throw`, threw, null);
  assertTruthy(`${template}: plan has 1 entry`, plan && plan.length === 1);
}

// ════════════════════════════════════════════════════════════════
// § 3. Shape-mistake guards still fire (non-object container)
// ════════════════════════════════════════════════════════════════

console.log("\n── § 3. Shape-mistake guards ──");

{
  // chart as a string (instead of object) should still be rejected
  const raw = makePlanJson([
    {
      sceneId: "sc_bad",
      template: "chart_bar",
      templateInputs: { chart: "not an object" },
      rationale: "bad shape",
    },
  ]);
  let threw = null;
  try {
    parseV28Plan(raw);
  } catch (err) {
    threw = err;
  }
  assertTruthy(
    "chart_bar with string chart: rejected with clear message",
    threw && /chart_bar inputs\.chart must be an object/.test(threw.message),
  );
}

// ════════════════════════════════════════════════════════════════
// § 4. The fallback for truly-unknown templates still works
// ════════════════════════════════════════════════════════════════

console.log("\n── § 4. Truly-unknown fallback still works (v28) ──");

{
  const raw = makePlanJson([
    {
      sceneId: "sc_made_up",
      template: "totally_made_up_template",
      templateInputs: { hero: "fallback content" },
      rationale: "this should fall back",
    },
  ]);
  const { plan, warnings } = parseV28Plan(raw);
  assertEq("made-up template: plan still produced", plan.length, 1);
  assertTruthy(
    "made-up template: warning mentions fallback",
    warnings.some(
      (w) => w.includes("unknown template") && w.includes("hero_statement"),
    ),
  );
}

console.log("\n──────────────────────────────────────────────────────────");
console.log(`Total: ${passes} passed, ${failures} failed`);
if (failures > 0) process.exit(1);
