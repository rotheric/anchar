# Proposal 0001 — Migrate text anchoring to a battle-tested library

- **Status:** Proposed
- **Author:** Markus Rother
- **Date:** 2026-06-20
- **Affects:** capture (`selection-capture/`), replay resolution (`resolver/`, `replay/`, `normalizer/`), rendering (`highlight-renderer/`), fragment format (`encoder/`)

---

## 1. Summary

The extension re-locates a previously-selected passage of text in a live web page
and presents it as a stepped, spotlighted highlight. The way we **store** a
passage (the selected text plus a short prefix/suffix of surrounding context) is
sound and industry-standard. The way we **resolve** that stored passage back to a
DOM range — flatten the page to a normalized string, find a character offset, map
the offset back through a separately-built text map — has been a recurring source
of off-by-one and coordinate-drift bugs.

This proposal records the decision to migrate the resolution and rendering layers
onto proven primitives:

- **Anchoring:** adopt a battle-tested text-quote anchoring library (Apache
  Annotator, or Hypothesis's `dom-anchor-text-quote`), moving to a **raw-text +
  fuzzy-match** model and deleting our custom normalizer.
- **Rendering:** adopt the native **CSS Custom Highlight API**, eliminating the
  DOM mutation (mark insertion, text-node splitting, blur-span wrapping) that
  currently feeds back into the resolver.

It also defines a **Phase 0** that ships immediately and independently: a
single-source-of-truth hardening of the existing resolver that removes the
remaining coordinate-disagreement bug class **without** a dependency or a
fragment-format change. Phase 0 is being implemented now; the library/rendering
migration (Phases 1–4) is staged behind the decisions in §9.

---

## 2. Background — current architecture

**Capture** (`selection-capture/`):

1. User selects text on a page.
2. We build a text map of visible text nodes, derive a normalized page string,
   and slice the selection out of it.
3. We compute the shortest prefix/suffix context that makes the selection unique.
4. We encode `{ selectedTextNormalized, prefixContextNormalized,
suffixContextNormalized }` per item into a URL fragment. **No offsets are
   stored.**

**Replay** (`replay/`, `resolver/`):

1. Decode the fragment back to text-quote descriptors.
2. Build a text map of the current page; derive a normalized page string.
3. For each descriptor, search the string for the quote, disambiguated by
   prefix/suffix → a character **offset + length** in normalized-string space.
4. Map that offset back to a DOM `Range` via the text map.
5. Wrap the range in `<mark>` and apply a spotlight blur (DOM mutation).

The **descriptor is text-based and robust**; the **offset is an ephemeral
intermediate** that exists only during step 3–4.

---

## 3. Problem statement

Every bug we have hit has the same shape: **two representations of the same text
that must agree, but are computed by different code or at different times.**

See the bug ledger in the appendix. The pattern:

- **Multiple parallel coordinate systems kept in lockstep by hand.** The resolver
  searches `flattenPageText(rawNodes)` (whole-string `normalize(join(" "))`),
  while the renderer maps through a text map whose `normStart`/`normEnd` are
  accumulated per segment. These two strings _happen_ to agree on tested pages
  but are produced by independent code paths and can drift.
- **A second coordinate system inside one segment:** `normOffsetToRaw` converts a
  normalized offset to a raw DOM character offset by re-deriving normalization
  rules; a leading-whitespace miscount shifted every highlight by one character.
- **A time axis:** offsets computed at detection (`document_idle`) were reused at
  render (navigation), against a DOM that had since changed (hydration, reveal
  animations, lazy content), shifting the highlight by several characters.
- **A feedback loop:** the renderer mutates the DOM it highlights; the next
  navigation rebuilds the text map from that mutated DOM. This makes failures
  intermittent and hard to reproduce.
- **Custom normalization is an extra coordinate system.** Because we store
  _normalized_ text, no off-the-shelf anchoring library is a drop-in: they match
  _raw_ `textContent`.

The root cause is architectural, not a specific arithmetic slip: **too many
representations of the same text, reconciled manually.**

---

## 4. Goals / non-goals

**Goals**

- Eliminate the coordinate-disagreement bug class structurally, not case by case.
- Tolerate pages that have changed slightly since capture (fuzzy matching).
- Stop mutating the page DOM to render highlights.
- Keep share links working (or migrate them deliberately, with a version tag).

**Non-goals**

- Changing what a passage _is_ (the text-quote + context descriptor stays).
- Supporting DOM-structural anchoring (XPath / node paths) — explicitly rejected
  (§6).
- Real-device / non-Chromium-non-Firefox browser support.

---

## 5. Root-cause analysis

The descriptor layer is correct. The fragility is concentrated in:

1. **Resolution** — N independent computations of "the page as searchable text"
   (`flattenPageText` in two call sites, plus the dead `extractPageText` walk in
   `replay/state.ts`), none of which is the canonical source the text map indexes
   into.
2. **Normalization** — a bespoke pipeline (NFC, strip non-alphanumerics, collapse
   whitespace, trim) applied at capture and re-applied at replay, whose inverse
   (`normOffsetToRaw`) must mirror it exactly.
3. **Rendering** — DOM mutation that the resolver later reads back.

A durable fix removes representations rather than aligning them.

---

## 6. Options considered

| #   | Option                                                             | What changes                                                                                                                                 | Robustness win                                | Cost                                      | Breaks links?           |
| --- | ------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------- | ----------------------------------------- | ----------------------- |
| 0   | **Single source of truth** (Phase 0, ships now)                    | One text map built per use; the searchable string is derived from the _same_ segments mapped through; offset is a private index never reused | Removes the coordinate-disagreement bug class | Low                                       | No                      |
| 1   | **Library anchoring** (Apache Annotator / `dom-anchor-text-quote`) | Replace hand-rolled flatten/offset/map with a tested text-quote → Range matcher; raw text + fuzzy                                            | Same as #0 + tolerates edited pages           | Medium (new dep, descriptor model change) | Yes (raw vs normalized) |
| 2   | **CSS Custom Highlight API** rendering                             | Highlights drawn over Ranges with zero DOM mutation; spotlight blur reworked as an overlay                                                   | Removes the render→resolve feedback loop      | High (renderer + blur rewrite)            | No                      |
| 3   | **DOM-structural anchoring** (XPath / node index)                  | Store _where_ in the tree                                                                                                                    | —                                             | —                                         | —                       |

**Reject #3 (mechanism):** the page a viewer loads is frequently not identical to
the one captured on — hydration reorders nodes, A/B variants, edits over time,
different sessions. Any descriptor tied to tree structure breaks the moment the
structure shifts; the highlight then lands on the wrong node or nowhere. Text-quote
survives because it re-finds by _content_. If not rejected, we would inherit a
descriptor that silently degrades on exactly the dynamic pages that motivate this
proposal.

### Library candidates

| Library                                                   | Approach                                                                                      | Verdict                                                                                                                                                                                                                                        |
| --------------------------------------------------------- | --------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Apache Annotator** (`@annotator/dom`)                   | W3C-aligned `TextQuoteSelector` matching; the maintained lineage of the Hypothesis work       | **Preferred**                                                                                                                                                                                                                                  |
| **Hypothesis `dom-anchor-text-quote` / `-text-position`** | Same matching, simpler API, fuzzy via `diff-match-patch`                                      | **Fallback** — proven but lightly maintained / frozen                                                                                                                                                                                          |
| **web-highlighter**                                       | selection → serialize (start/end positions relative to a root) → re-highlight by DOM mutation | **Rejected:** position-relative serialization is _more_ fragile across page change (close to the rejected DOM-structural model), and it mutates the DOM like our current renderer — lateral on rendering, a downgrade on cross-page robustness |
| **mark.js**                                               | highlight all occurrences of a string/regex by DOM mutation                                   | **Rejected:** no disambiguation — cannot pick _the_ occurrence the user selected when the text repeats, which is the entire purpose of prefix/suffix context                                                                                   |

There is no strong third-party library for the rendering half; the right primitive
is the **native** Custom Highlight API (no dependency, no DOM mutation).

### The honest caveat about libraries

The preferred libraries use the **same** flatten → offset → map architecture we
have. Adopting one does **not** validate "offsets are the wrong architecture"; it
provides _offsets done correctly, plus fuzzy matching_. The real win is offloading
deceptively deep arithmetic and gaining edit tolerance — not a new paradigm. The
integration cost is concentrated in three places the library will **not** solve
for us:

- **Normalization model.** A clean adoption means storing _raw_ text and letting
  fuzzy matching absorb whitespace/punctuation differences — i.e. deleting our
  normalizer. Half-adopting (keeping normalized offsets, borrowing only the
  offset→Range mapper) re-introduces the normalized-vs-raw seam the off-by-one
  lived in.
- **Visibility policy.** Libraries match `textContent`, which includes
  `script`/`style` and hidden/`sr-only` nodes. Our `isTextNodeVisible` filtering
  (invisible-duplicate text, `sr-only`, word-joiner cases) is domain logic we keep.
- **Rendering.** Anchoring libraries return a Range; they do not draw anything.

---

## 7. Recommended target architecture

- **Descriptor:** text-quote (`exact`, `prefix`, `suffix`) — unchanged in spirit,
  but stored **raw** (un-normalized) under a new fragment version.
- **Resolution:** Apache Annotator's `TextQuoteSelector` matcher, scoped to a root
  with our visibility filtering applied, returning a DOM `Range`. Fuzzy tolerance
  on. Custom normalizer deleted.
- **Rendering:** CSS Custom Highlight API. Spotlight blur reworked as a
  viewport overlay that cuts out the highlight's client rects, so rendering never
  mutates page DOM.

---

## 8. Why Phase 0 first

Phase 0 (single source of truth) is the direct cure for the bug class that has
actually been hurting us, it carries no dependency and no link-format change, and
it is low-risk. It also de-risks the migration: once resolution flows through a
single canonical text map, swapping the matcher in Phase 1 is a contained change
behind one seam rather than a tangle of three flatten paths.

---

## 9. Migration plan

- **Phase 0 — Single source of truth (now, no dep, no link change).**
  Introduce `pageTextFromSegments(segments)` as the one canonical searchable
  string, derived from the same per-segment normalization that defines each
  segment's span, so `pageText.slice(normStart, normEnd) === normalize(rawText)`
  holds by construction. Route all capture and replay resolution through it.
  Retire the dead `extractPageText` path. Keep the re-resolve-at-render fix.

- **Phase 1 — Introduce the anchoring seam + library (raw + version tag).**
  Define an `Anchorer` interface (`describe(range) → selector`,
  `resolve(selector, root) → Range | null`). Implement it with Apache Annotator
  over raw text. Add a fragment **version marker**; keep the existing decoder for
  v1 (normalized) links.

- **Phase 2 — Fuzzy matching.**
  Enable approximate matching for edited pages; tune the tolerance threshold;
  add a confidence floor below which we skip rather than mis-highlight.

- **Phase 3 — Custom Highlight API rendering.**
  Replace `<mark>` wrapping with `CSS.highlights`. Rework the spotlight blur as an
  overlay. Remove the render→resolve feedback loop.

- **Phase 4 — Remove legacy machinery.**
  Delete the custom normalizer, `normOffsetToRaw`, the hand-rolled offset mapping,
  and the v1 fragment decoder once telemetry/usage allows.

---

## 10. Fragment versioning

Add an explicit version marker to the fragment grammar (the encoder already
distinguishes the extension fragment from a native hash). v1 = current normalized
descriptors; v2 = raw descriptors for the library matcher. Replay dispatches on
version; v1 links keep resolving through the legacy path until Phase 4.

---

## 11. Risks & mitigations

- **Firefox Custom Highlight API floor.** Firefox shipped it relatively recently;
  the codebase already carries notes for older Firefox. **Mitigation:** confirm a
  minimum-version policy before Phase 3; fall back to DOM-mutation rendering below
  the floor if older Firefox must be supported.
- **Fuzzy false positives.** Approximate matching can land on the wrong passage.
  **Mitigation:** confidence threshold + skip-on-low-confidence; keep
  prefix/suffix context to anchor the match.
- **Dependency / CSP.** Extensions are size- and CSP-sensitive. `diff-match-patch`
  is small, pure-JS, no `eval`. **Mitigation:** verify bundle impact; both
  candidates are dependency-light.
- **Link compatibility.** v2 raw descriptors won't resolve under v1 logic and vice
  versa. **Mitigation:** version tag + dual decoder (Phase 1).

---

## 12. Validation strategy

The recurring lesson: **a single-snapshot test gives false confidence.** Two
fixes were declared "verified" against synthetic pages and the static HTML, yet
the bug persisted, because the failure only appears across the **load → mutate →
navigate** timeline on the live, hydrated page.

Every phase must be validated by driving the **real load-then-navigate sequence
against the live page in a real browser** (Playwright), not just a one-shot
resolve-and-draw. The Phase 0 regression test already encodes this by mutating the
DOM between detection and render.

---

## 13. Decisions required

1. **Are existing share links sacred?** If no (prototype), go straight to raw +
   fuzzy. If yes, ship the v2 version tag and keep the v1 decoder.
2. **Do we need to tolerate page edits?** If yes → fuzzy matching is the reason to
   take the dependency. If "exact text or no highlight" is acceptable, Phase 0
   alone may suffice and we keep zero dependencies.
3. **Minimum Firefox version** (gates Phase 3 / Custom Highlight API).

---

## Appendix — bug ledger

| Symptom                                                                | Disagreeing representations                               | Root cause                                                                              |
| ---------------------------------------------------------------------- | --------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| Highlight shifted ~1 char (start on leading space, dropped final char) | normalized offset ↔ raw DOM char offset                   | `normOffsetToRaw` counted a leading whitespace run that `normalize()` trims             |
| Highlight shifted several chars toward the end on the live page        | detection-time offset ↔ render-time DOM                   | offset computed at `document_idle` reused at navigation against a hydrated/animated DOM |
| Latent: two page strings that agree only by coincidence                | `flattenPageText(join)` ↔ per-segment `normStart/normEnd` | independent code paths for the same canonical text (addressed by Phase 0)               |
| Latent: render mutates DOM that the next resolve reads                 | DOM-before-highlight ↔ DOM-after-highlight                | `<mark>`/blur-span mutation feedback loop (addressed by Phase 3)                        |
