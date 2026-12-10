# ADR 0002: Isolate Imported HTML In A Sandboxed Iframe

Status: Accepted

## Context

StudyHTML imports arbitrary user HTML, including interactive course material. The reader parent owns IndexedDB and application state, so imported content must not gain same-origin access.

## Decision

Continue using `sandbox="allow-scripts"` without `allow-same-origin`, strict CSP, safe-mode sanitization, one-time session/nonce validation, and MessageChannel. The first iframe load opens a bounded handshake window; the runtime must prove possession of the session/nonce before the parent creates the only channel. Do not expose high-privilege native interfaces to arbitrary iframes.

## Alternatives

- Render imported HTML in the parent origin: simple but unsafe.
- Add `allow-same-origin`: improves convenience but breaks the isolation boundary.
- Keep the opaque-origin sandbox and narrow protocol: strongest fit for the existing architecture.

## Reasons And Evidence

The current isolation model already supports trusted interactions while preventing direct DOM, localStorage, and IndexedDB access. Existing tests cover script/frame/refresh/navigation sanitization and message validation.

## Costs And Limits

Opaque origins require `*` for initial window-message delivery, so receiver-side source/origin/session/nonce checks are essential. Chromium dispatches the iframe `load` event before the queued runtime hello, so a strictly pre-load hello is not viable. A destroyed document can also produce an unload message with `event.source === null`; that path accepts only the opaque origin plus the active session/nonce. Some browser APIs are unavailable inside the frame by design.

Milestone B.1 adds a parent-side fallback: each post-handshake `load` sends a fresh challenge through the existing port. Only the still-live runtime can confirm it; missing confirmation or a second load during handshake revokes the channel. No later load receives a new port or credentials. This detects lifecycle changes when `pagehide` is lost, but session/nonce do not isolate scripts that already execute within the same imported iframe. CSP, sandbox, and narrow protocol remain the primary boundaries.

## Revisit When

Revisit only if a required capability cannot be implemented safely inside the sandbox. Any change requires a new security review and regression tests.

## Related Milestone And State

Accepted. Milestone B added bounded post-load hello validation and bootstrap removal. B.1 commit `ed5b8a4` adds parent-initiated load confirmation and permanent revocation on failed confirmation; independent re-review is pending.
