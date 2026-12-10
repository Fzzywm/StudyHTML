# ADR 0005: Treat Old Chrome 81 Failures As Historical

Status: Accepted

## Context

Earlier reports on Chrome 81.0.4044.117 described severe lag and a large lower-half blank area. The user has since updated Chrome and explicitly reports that both problems disappeared.

## Decision

Retain the old reports as historical evidence. Do not treat them as current-browser failures, a phase-5 regression by default, or justification for rewriting working modules.

## Alternatives

- Continue optimizing for Chrome 81: spends the current milestone on an environment the user no longer uses.
- Assume all performance risk is gone: unsafe because the future Android WebView is a separate runtime.
- Preserve history and measure the actual target runtime: matches current evidence and product direction.

## Reasons And Evidence

Latest user feedback outranks older plans. The prior diagnostics still explain the old symptoms, but they do not describe the updated browser or the future APP WebView.

## Costs And Limits

Older browsers remain unsupported for the severe regression scenario. The APP WebView may still introduce new compatibility or performance issues.

## Revisit When

Revisit if the user returns to the old browser or if the target APP WebView reproduces similar symptoms with current diagnostics.

## Related Milestone And State

Accepted for milestone B. Target-device APP validation belongs to milestones C and D.
