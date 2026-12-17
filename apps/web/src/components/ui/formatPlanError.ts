// v0.27.6d — Plan-error formatter.
//
// Wraps the raw error strings emitted by parseV27Plan / JSON.parse
// with a {title, help} pair the StageCard surfaces inline. The user
// shouldn't have to read JSON.parse error strings to recover from
// an AI-output failure; this maps the three categories we see in
// production into actionable guidance.
//
// Pure function, no React, no I/O. Lives in its own module so the
// v0.27.6d smoke can test it directly without instantiating the
// PipelineRunner component.
//
// The categories cover what parseV27Plan throws:
//
//   1. "unknown template" — usually means the AI hallucinated a
//      template name (typo, made-up name) or its output got
//      truncated mid-string. Re-run is the right fix.
//
//   2. "X requires 'field'" — the AI returned a template but didn't
//      provide a required input. Re-run; if persistent, the script
//      line itself may be unusual (e.g. an instruction that doesn't
//      cleanly fit one of the five templates).
//
//   3. JSON parse failure — the output isn't valid JSON. AI most
//      likely truncated mid-output (context window) or wrapped the
//      response in unexpected prose. Shorter scripts help.
//
//   4. Default — fall through to surfacing the raw error as the
//      "help" body so the user has something to act on, with a
//      generic "Plan parsing failed" title. Better than nothing
//      and the smoke locks the contract.

export interface PlanErrorDisplay {
  title: string;
  help: string;
}

export function formatPlanError(err: string): PlanErrorDisplay {
  // Order matters: more-specific patterns before more-general ones.
  // The "JSON" check would otherwise swallow the more-informative
  // "unknown template" / "requires 'field'" categories because the
  // parser's error messages happen to mention "JSON" in places.
  if (/unknown template/i.test(err)) {
    return {
      title: "AI returned an invalid template name",
      help:
        "This usually means the AI's output got truncated. Try running the plan again.",
    };
  }
  // Order of field extraction matters: try the dotted-path form
  // ("requires inputs.hero") FIRST, because the simpler form
  // ("requires 'hero'") matches a substring of the dotted-path
  // message and would extract "inputs" as the field name. The
  // parser's actual error messages use both forms (the v0.27.6b
  // hero_statement / cinematic_quote check uses inputs.hero, the
  // older "requires 'pair'" form is kept for compatibility).
  const reqDotted = err.match(/requires inputs\.(\w+)/i);
  const reqQuoted = err.match(/requires '(\w+)'/i);
  const reqMatch = reqDotted ?? reqQuoted;
  if (reqMatch) {
    const field = reqMatch[1];
    return {
      title: `AI didn't provide '${field}' for one of the scenes`,
      help:
        "Re-run the plan; if it persists, the script may have an unusual line that the AI couldn't classify cleanly.",
    };
  }
  if (/JSON/i.test(err)) {
    return {
      title: "AI's output wasn't valid JSON",
      help:
        "The plan was malformed. Re-run; if it persists, try shortening the script (the AI may be hitting context limits).",
    };
  }
  return {
    title: "Plan parsing failed",
    help: err,
  };
}
