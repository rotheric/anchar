# Browser Extension Prototype Specification: URL-Fragment Text Highlight Replay

## 1. Summary

Build a cross-browser prototype extension for **Chrome/Chromium** and **Firefox** that lets a user:

1. select arbitrary text on normal HTTP/HTTPS web pages,
2. store multiple non-consecutive selections in an ordered list,
3. generate a single shareable URL whose **fragment** (`#...`) encodes all stored selections,
4. open that URL later and have the extension detect the fragment,
5. replay the selections one at a time as a guided **presentation** using **Prev** and **Next** controls, with only the active selection highlighted and the rest of the page de-emphasized, and the active selection scrolled into view.

Replay is a presentation experience rather than a static set of highlights: the sequence opens on a neutral "intro" slide (the untouched page), steps through one highlighted selection at a time, and ends on a neutral "outro" slide (the untouched page again). Each selection is shown in two phases — first with a "spotlight" blur de-emphasizing the rest of the page so the reader's attention is drawn to the passage, then with the blur removed so the highlighted passage can be read back in its surrounding context before moving on. See §5.6.

> **Implementation status (prototype):** The two-phase spotlight/blur described
> throughout §1 and §5.6 is the _target_ design but is currently **disabled** in
> the shipped build via the `SPOTLIGHT_ENABLED` flag (`src/shared/config.ts`).
> With it off, replay is a single-phase walk — intro → one highlight per step
> (no blur) → outro. The blur and two-phase machinery is retained and re-enabled
> by flipping the flag back to `true`. Sections below describe the full design.

The encoded fragment must be sufficient on its own to reproduce the highlight sequence. No server-side storage or external state is allowed.

This is a **prototype**, optimized for validating interaction design, fragment encoding, matching strategy, and replay behavior.

---

## 2. Purpose and Scope

## 2.1 Purpose

Provide a lightweight browser-extension workflow for creating and sharing links that replay selected text highlights on a page, using only URL fragment data.

## 2.2 Primary users

- A person reading a web page who wants to mark several meaningful passages
- A person receiving the generated link and stepping through the referenced passages in order

## 2.3 Desired outcomes

- Users can capture several text fragments from a page without needing an account or backend
- Users can reorder or remove captured fragments before generating the final URL
- The generated URL is self-contained
- Opening the URL on a supported page enables deterministic replay of the captured fragments

## 2.4 Non-goals

- PDF support
- `file://` pages
- reader mode support
- iframe-specific capture/replay guarantees
- robust support for highly dynamic SPAs
- collaborative annotations
- comments, tags, or notes on selections
- persistent cloud sync
- fuzzy semantic matching
- DOM-position anchoring in the prototype

## 2.5 Release type

Prototype.

## 2.6 Success metrics

- A user can capture at least 3 non-consecutive selections from a supported page
- A user can reorder and remove selections in the side panel
- A user can copy a single generated URL containing all selections in one fragment
- On reopening the URL on the same page content, the extension can replay selections with Prev/Next
- In the common happy path, matching succeeds for at least 90% of captured selections on unchanged pages
- Unmatched selections are skipped without breaking replay

---

## 3. Supported Platforms and Environment

## 3.1 Browser targets

- Chrome/Chromium-based browsers
- Firefox

## 3.2 Extension model

Use a shared core implementation with thin browser-specific packaging/adaptation where necessary.

## 3.3 Page scope

Supported:

- normal `http://` and `https://` pages

Not supported in prototype:

- PDFs
- browser internal pages
- extension pages from other extensions
- `file://` URLs
- special reader modes
- nonstandard protocols

---

## 4. Core User Flows

## 4.1 Capture and generate link

1. User opens a supported web page
2. User selects text in the page
3. User triggers “store selection” either by:
   - a side-panel button, or
   - a keyboard shortcut

4. Extension reads the current DOM selection
5. Extension normalizes and validates the selection
6. Extension computes compact context anchors for that selection
7. Extension stores the selection in the current side-panel list
8. Extension clears the native browser text selection
9. User repeats for additional fragments
10. User reviews the list in the side panel
11. User removes and/or reorders fragments as needed
12. User clicks “Copy URL”
13. Extension serializes all fragments into one compact payload
14. Extension base64-encodes the payload and writes a full URL with a single `#...` fragment to clipboard

## 4.2 Open and replay link

1. User opens a URL containing a supported extension fragment
2. Extension detects the fragment format/version
3. Extension decodes and validates the payload
4. Extension attempts to resolve each encoded text fragment against page text
5. Extension builds a replay sequence from matched items only
6. Extension displays replay controls and shows a toolbar action badge ("✓") indicating an active presentation
7. Replay opens on the neutral **intro** slide: the page is untouched (no highlight, no blur)
8. User clicks **Next** or **Prev** (or uses the presentation keyboard shortcuts)
9. Extension activates the matched fragment for the current slide and scrolls it into view; each active slide is stepped through in two phases — first the **spotlight** phase (highlight + blur on the rest of the page), then the **reveal** phase (highlight only, blur removed) — before advancing to the next fragment
10. Stepping past the last matched fragment's reveal phase lands on the neutral **outro** slide, where the page returns to its untouched state
11. Buttons are disabled only at the neutral slides: **Prev** at the intro, **Next** at the outro

---

## 5. Functional Requirements

## 5.1 Extension UI

### 5.1.1 Side panel

The extension must provide a browser side panel as the primary UI surface for both capture and replay.

The side panel must contain:

- current page capture list
- button to store current selection
- button to copy final URL
- controls to remove a stored fragment
- controls to reorder fragments
- replay controls when a supported fragment is present:
  - Prev
  - Next

- status/error area

The side panel is the canonical control surface. The prototype does not require a popup as the main workflow.

### 5.1.2 Keyboard shortcuts

The extension registers three browser commands in the manifest, each with a default key binding:

- **`capture_selection`** — store the current page selection (equivalent to the side-panel store action). Default `Ctrl+Shift+H` (mac `Cmd+Shift+H`).
- **`navigate_presentation_prev`** — step the presentation backward (equivalent to **Prev**). Default `Alt+Up` (mac `Cmd+Up`).
- **`navigate_presentation_next`** — step the presentation forward (equivalent to **Next**). Default `Alt+Down` (mac `Cmd+Down`).

In addition to the manifest commands, the content script handles in-page presentation shortcuts directly: **`Alt` or `Cmd` + `ArrowUp`** drives **Prev** and **`Alt` or `Cmd` + `ArrowDown`** drives **Next**. These in-page shortcuts are active only while a replay sequence exists, and are ignored when keyboard focus is in an editable field (`input`, `textarea`, `select`, or a `contenteditable` element) or when the event has already been handled.

### 5.1.3 Selection clearing

After successfully storing a selection, the extension must clear the active native selection on the page.

---

## 5.2 Selection capture

### 5.2.1 Supported selection shape

The prototype must support “any text” as visible page text, including cases where the selected text spans:

- inline elements
- styled spans
- links
- formatting boundaries
- paragraph boundaries where browser selection APIs expose a continuous range

### 5.2.2 Selection source

Selection must be read from the live DOM selection/range APIs.

### 5.2.3 Rejected selections

The extension must reject:

- empty selections
- selections that normalize to empty
- selections from unsupported pages
- selections exceeding the prototype’s maximum payload constraints

### 5.2.4 Multiple stored fragments

The extension must allow multiple non-consecutive selections to be stored for the same page session.

### 5.2.5 Stored list ordering

Newly stored fragments must initially appear in order of capture.
Users must then be able to manually reorder the list.

---

## 5.3 Stored fragment model

Each stored fragment in the prototype must be represented by text-based anchoring only.

Required fields per fragment:

- `selectedTextNormalized`
- `selectedTextDisplay` or equivalent preview text for side panel
- `prefixContextNormalized`
- `suffixContextNormalized`
- optional compact metadata needed for encoding/versioning

Not included in prototype:

- DOM position hints
- XPath/CSS selectors
- text node indices

Future requirement:

- DOM position hints may be added later as a fallback anchoring strategy.

---

## 5.4 Anchor generation

## 5.4.1 General approach

Each selection must be encoded using:

- the normalized selected text
- a compact normalized prefix
- a compact normalized suffix

The goal is to keep fragments short while still uniquely identifying the intended match on the page.

## 5.4.2 Prefix/suffix minimization

During capture, the extension must attempt to reduce prefix and suffix to the shortest lengths that still disambiguate the selected text within the normalized page text.

The minimization algorithm must:

1. find all occurrences of the normalized selected text within normalized page text
2. test candidate prefix/suffix windows around the intended occurrence
3. choose the smallest context combination that uniquely identifies the intended occurrence
4. store that reduced context

## 5.4.3 Disambiguation requirement

A captured fragment should only be considered high-confidence if the tuple:

`prefix + selectedText + suffix`

uniquely identifies one occurrence in the normalized page text.

**Prototype behavior / known limitation.** The minimization algorithm grows context up to the configured maximum window in an attempt to make the tuple unique. However, the prototype does **not** track or surface confidence: every captured item is stored with `status: "ready"` regardless of whether uniqueness was achieved. There is no lower-confidence status set at capture time and no warning shown in the panel. If context cannot be made unique within the maximum window, the fragment is stored anyway; at replay it is treated like any other fragment and, if it cannot be uniquely resolved, it is **silently skipped** and counted only in the "X of Y matched" summary (see §5.6.5). The aspirational "mark as lower-confidence / show a warning" behavior is therefore not implemented.

For the prototype, link generation may still proceed.

## 5.4.4 Compactness

The implementation should prioritize compact context lengths over human readability.

---

## 5.5 Text normalization and matching

## 5.5.1 Matching policy

Replay matching must use **exact normalized text matching** with prefix/suffix disambiguation.

## 5.5.2 Normalization requirements

Normalization makes matching tolerant to:

- punctuation and symbol variation
- style/formatting element boundaries
- whitespace differences caused by DOM segmentation

The exact pipeline, applied **identically** at capture and replay, is, in order:

1. Unicode **NFC** normalization
2. **Remove every character that is not a Unicode letter (`\p{L}`), digit (`\p{N}`), or whitespace.** This drops ASCII punctuation, Unicode punctuation/symbol categories, and modifier letters (e.g. the U+02BC modifier apostrophe).
3. Collapse runs of whitespace to a single ASCII space
4. Trim leading/trailing whitespace

Note that punctuation tolerance is achieved by **removal, not folding**: the prototype does not map punctuation to a canonical class — it strips it entirely from both capture text and page text. Because capture and replay strip identically, matching stays symmetric.

Consequences (documented behavior and limitations):

- Punctuation and symbols are dropped from the stored fragment and from the searchable page text alike. For example, `"C++"` normalizes to `"C"`, `"$5.99"` normalizes to `"599"`, and `"don't" === "dont" === "donʼt"`.
- A selection consisting **only** of punctuation or symbols (e.g. `"---"` or `"©"`) normalizes to the empty string and is therefore rejected at capture (see §5.2.3).
- Two passages that differ only in punctuation become indistinguishable after normalization, which can increase ambiguity (and therefore the need for surrounding context, or cause a skip at replay).

In addition, DOM text-node strings are joined with a space separator before normalization so adjacent text nodes do not concatenate without whitespace; this is what flattens text across inline/style DOM boundaries into a continuous searchable representation.

The normalization module is the single source of truth in code, exercised by tests, so capture and replay always use the same pipeline.

## 5.5.3 Display text vs normalized text

The side panel may display user-friendly text excerpts, but matching must operate on normalized text.

## 5.5.4 Ambiguity handling during replay

Replay must resolve each fragment by:

1. finding normalized occurrences of the selected text
2. filtering by prefix/suffix context
3. selecting the unique surviving occurrence if available

If no unique match is found, the fragment is considered unmatched.

No fuzzy semantic matching is required.

---

## 5.6 Replay behavior

## 5.6.1 Trigger

When a supported encoded fragment is present in the URL, the extension must recognize it and expose replay controls in the side panel.

## 5.6.2 Control set

Replay controls for the prototype:

- **Prev**
- **Next**

Not required:

- Play
- Stop
- Auto-advance

## 5.6.3 Active item behavior

At any time, at most **one** matched fragment is highlighted, rendered as a single active `<mark>` element (or, for selections that cross element boundaries, one `<mark>` per covered text-node fragment).

When the active replay slide changes, the extension must:

- remove or deactivate the previous highlight (and revert the previous spotlight blur)
- activate the new highlight
- apply the spotlight blur to the rest of the page **in the spotlight phase only** (see §5.6.4 and §5.6.6)
- scroll the active match into view

On a neutral slide (intro or outro) no fragment is highlighted and no blur is applied; the page is in its untouched state.

## 5.6.4 Presentation model: neutral slides and slide phases

Replay is modeled as a presentation with a position index that runs over the range `[-1, 0, 1, …, N-1, N]`, where `N` is the number of matched fragments:

- **index `-1` — intro slide:** the page is untouched (no highlight, no blur). This is the initial position when a sequence is built, so the page stays normal until the user advances into the first highlight.
- **index `0 … N-1` — active slides:** the corresponding matched fragment is highlighted. Each active slide is shown in **two phases** the user steps through in turn:
  - **spotlight phase:** the fragment is highlighted **and** the rest of the page is blurred to focus attention on the passage (see §5.6.6).
  - **reveal phase:** the same fragment stays highlighted but the blur is removed, so the audience can read the passage back in its surrounding context before moving on.
- **index `N` — outro slide:** the page is untouched again (no highlight, no blur).

So the page passes through `nothing → highlight + blur → highlight only → next highlight + blur → …`. **Next** steps `intro → (0, spotlight) → (0, reveal) → (1, spotlight) → (1, reveal) → … → (N-1, reveal) → outro` and stops at the outro. **Prev** is the exact reverse: `outro → (N-1, reveal) → (N-1, spotlight) → … → (0, spotlight) → intro` and stops at the intro. (When there are zero matched fragments there is no sequence; see §5.6.8.)

## 5.6.5 Edge behavior

Because of the intro/outro neutral slides, the controls disable only at the two neutral ends, not at the first/last highlighted item or at any phase within a slide:

- **Prev** is disabled **only at the intro slide**. At the first matched item's spotlight phase, **Prev** is enabled and steps back to the intro slide.
- **Next** is disabled **only at the outro slide**. At the last matched item's reveal phase, **Next** is enabled and steps forward to the outro slide.

## 5.6.6 Spotlight blur

While a matched fragment is active, the extension de-emphasizes the rest of the page with a "spotlight" blur:

- Everything is blurred **except** the active highlight and its chain of ancestor elements up to `<body>` (the protected set).
- The blur is applied as an inline `filter: blur(...)`, composed with any pre-existing filter (inline or stylesheet-defined) so existing visual effects are preserved while the spotlight is active. Loose text nodes that need to be blurred are temporarily wrapped in a span carrying the filter.
- The blur is fully reverted when stepping from the spotlight phase to the reveal phase of the same slide, leaving the slide, advancing/retreating to another slide, reaching a neutral slide, or deactivating replay — restoring the page to its original appearance with no residual inline styles or wrapper elements. In the reveal phase the highlight remains but no blur is applied.
- The blur **fades in and out smoothly** rather than snapping on and off: a CSS `filter` transition animates the blur as the spotlight is applied or removed (when leaving the slide, stepping to the reveal phase, etc.). The structural cleanup (unwrapping span wrappers, restoring inline filters) is deferred until the fade-out finishes, and a new spotlight that arrives mid-fade supersedes the in-progress transition. The animation is skipped when the user has `prefers-reduced-motion: reduce` set, falling back to an instant change. The highlight `<mark>` itself does not fade — only the surrounding blur.

## 5.6.7 Unmatched item behavior

If a fragment cannot be matched during replay, the extension must **skip it** and continue building/using the sequence from matched items only. Only matched items enter the presentation sequence; skipped fragments are counted only in the "X of Y matched" summary.

This must not block replay of other fragments.

## 5.6.8 No-match case

If zero fragments match:

- no page highlight is shown
- replay controls are disabled or hidden
- the side panel must show a clear status such as “No selections could be resolved on this page”

---

## 5.7 Remove and reorder

## 5.7.1 Remove

Users must be able to remove any stored fragment before URL generation.

## 5.7.2 Reorder

Users must be able to reorder stored fragments before URL generation.

The final serialized fragment order must reflect the user-defined order, not page order.

## 5.7.3 Replay order

Replay must follow encoded order exactly, after dropping unmatched fragments.

---

## 5.8 Copy URL generation

## 5.8.1 Single fragment

The final generated URL must contain all encoded selections in a **single URL fragment** after `#`.

## 5.8.2 Copy action

The side panel must provide a “Copy URL” action that writes the generated URL to the clipboard.

## 5.8.3 Base URL handling

The generated URL must preserve the current page URL excluding any previous highlight fragment managed by the extension, then append the new extension fragment.

## 5.8.4 Existing fragment interaction

The prototype must define one deterministic behavior for pages already containing a non-extension fragment. Recommended prototype behavior:

- replace the current fragment with the extension-managed fragment when copying the new URL

This behavior must be made explicit in the UI or documented as a limitation.

---

## 6. URL Fragment Encoding

## 6.1 General requirements

The fragment format must be:

- compact
- versioned
- base64-encoded
- suitable for a single URL fragment payload

## 6.2 Versioning

The encoded payload must begin with a version indicator, implemented as:

- a version prefix and/or
- a version byte in the binary payload

At minimum, version `1` must be defined for the prototype.

## 6.3 Encoding style

The prototype should use a compact binary or binary-like packed structure, then encode it using URL-safe base64.

Recommended:

- URL-safe base64 alphabet
- no padding if feasible
- compact field lengths or varint-like length prefixes

## 6.4 Suggested payload structure

Version 1 payload should encode:

- format version
- fragment count
- for each fragment:
  - selected text
  - prefix context
  - suffix context

Optional:

- flags byte per fragment for future compatibility

## 6.5 String encoding

All text payload components must use a deterministic character encoding, preferably UTF-8.

## 6.6 Fragment marker

The extension should reserve a recognizable marker or internal signature so it can quickly determine whether a page fragment belongs to this extension format before attempting decode.

Example pattern concept:

- `#h1:...`
  or
- raw base64 with internal magic/version bytes

The exact format must remain compact.

## 6.7 Size constraints

The prototype must define and enforce a practical maximum payload size to reduce failure risk with long URLs.

When the generated payload exceeds the configured limit:

- “Copy URL” must fail gracefully
- the panel must explain that the selection set is too large for a shareable URL

Recommended prototype default:

- conservative URL size target in the low kilobyte range, browser-tested

---

## 7. Data Model

## 7.1 In-memory capture model

```text
SelectionItem
- id: string
- displayText: string
- selectedTextNormalized: string
- prefixContextNormalized: string
- suffixContextNormalized: string
- captureOrder: number
- userOrder: number
- status: enum { ready, ambiguous, unmatched, invalid }
```

In the prototype, captured items are always created with `status: "ready"`. The other enum values (`ambiguous`, `unmatched`, `invalid`) are defined for forward compatibility but are not set at capture time — low-confidence or ambiguous captures are not flagged (see §5.4.3); ambiguity surfaces only as a silent skip at replay.

## 7.2 Replay model

```text
ReplayItem
- sourceSelectionId: string
- order: number
- resolved: boolean
- domRange or equivalent renderable page target
- resolutionStatus: enum { matched, unmatched, ambiguous_skipped }
```

---

## 8. UI and Behavior Details

## 8.1 Side panel capture list

Each stored item in the list must show:

- a short text preview
- remove control
- reorder control

The preview should be derived from the selected text, not full context strings.

## 8.2 Status messages

The side panel must communicate:

- selection stored successfully
- selection rejected
- fragment copied
- payload too large
- replay data detected
- X of Y selections matched
- no selections matched

## 8.2.1 Toolbar action badge

While a tab has an active replay sequence, the extension shows a green badge ("✓", background `#1e8e3e`) on its toolbar action and updates the action title to indicate presentation mode is active. The badge is cleared (and the title reset) when replay is cleared for the tab or when fragment decoding fails. The badge therefore signals "this page has a shareable highlight presentation ready to step through."

## 8.3 Highlight rendering

The active replay selection must be visibly highlighted on the page, rendered as one or more `<mark>` elements with a distinct background color.

The highlighted text must stay **readable on any page**, regardless of the page's own text color or `mark` styling. Rather than inheriting the page text color (which can produce unreadable combinations such as white text on the highlight), the extension derives the highlight's text color from its background using a WCAG relative-luminance contrast check, choosing near-black or white — whichever contrasts more strongly. Both the highlight background and the derived text color are applied with `!important` so a page's own stylesheet cannot override the highlight into an unreadable state.

To draw attention to the active passage, in a slide's **spotlight phase** the extension simultaneously applies a **spotlight blur** to the rest of the page: everything except the active highlight and its ancestor chain is blurred. In the slide's **reveal phase** the highlight remains but the blur is removed; the blur is also fully reverted when the highlight changes or replay is left (see §5.6.4 and §5.6.6).

Prototype requirement:

- a clear visual distinction that is easy to detect after scroll

Only the currently active replay target is highlighted, and only on active (non-neutral) slides.

## 8.4 Scroll behavior

On Prev/Next:

- scroll the active match into view
- prefer centered or near-centered viewport placement where practical

## 8.5 Selection after add

After storing a selection, the visible page selection must be cleared so the user can continue reading/selecting.

---

## 9. Error Handling

## 9.1 Decode failures

If a URL fragment appears to target the extension but cannot be decoded:

- do not crash
- do not modify page state
- show an error/status in side panel

## 9.2 Unsupported page

If the current page is unsupported:

- disable capture controls
- show unsupported-page status

## 9.3 Oversized payload

If encoded fragment length exceeds the configured limit:

- prevent copy
- display actionable error text

## 9.4 Ambiguous replay match

If a fragment cannot be uniquely resolved:

- skip it silently (it never enters the presentation sequence)
- count it only in the "X of Y matched" summary — the prototype does not flag it with an `ambiguous`/`unmatched` status (see §5.4.3 and §7.1)
- continue replay sequence construction

## 9.5 Empty replay sequence

If all fragments fail:

- no active highlight
- Prev/Next disabled
- visible explanation in panel

---

## 10. Non-Functional Requirements

## 10.1 Performance

Prototype targets:

- storing a selection should feel immediate on ordinary article pages
- initial replay resolution on typical content pages should complete within approximately 500 ms on modern desktop hardware
- Prev/Next navigation should update highlight and scroll within approximately 150 ms after click, excluding browser scroll animation time

These are prototype targets, not hard production SLAs.

## 10.2 Reliability

- The extension must not break normal page interaction if matching or decoding fails
- Invalid payloads must fail safely
- Capture and replay logic must be deterministic for the same page text and normalization rules

## 10.3 Security

- No remote code execution
- No server communication required for core feature
- No transmission of page text to external services
- Clipboard writes only on explicit user action
- Fragment parsing must validate lengths and boundaries to avoid malformed-payload issues

## 10.4 Privacy

- All capture, encoding, decoding, and matching must occur locally in the browser
- No backend storage
- No analytics required for prototype unless explicitly enabled in development builds

## 10.5 Accessibility

The side panel and replay controls must support:

- keyboard navigation
- visible focus states
- labeled buttons
- screen-reader-readable control names/status text

Keyboard shortcut behavior must not be the only way to store selections; the side-panel button is also required.

## 10.6 Scalability

Prototype only needs to scale to:

- dozens of stored selections per page, subject to URL size limits

Large-document optimization is desirable but not required beyond reasonable responsiveness.

## 10.7 Observability

For prototype development:

- local debug logging may be enabled
- logging must not expose captured text externally
- production prototype build should default to minimal logging

---

## 11. Data and Interfaces

## 11.1 Internal modules

Suggested modules:

- selection capture
- normalization
- anchor minimization/disambiguation
- payload encoder/decoder
- replay resolver
- highlight renderer
- side-panel state management
- browser integration adapters

## 11.2 Browser APIs

Likely required APIs:

- side panel API or browser-equivalent
- active tab/content script messaging
- commands/keyboard shortcuts
- clipboard write support
- storage for temporary local extension state if needed
- scripting/content injection according to browser packaging needs

## 11.3 Content script responsibilities

The content script should:

- extract current selection
- build normalized page text map
- resolve encoded selections against page text
- create/remove active highlight
- scroll active target into view

## 11.4 Side panel responsibilities

The side panel should:

- present capture list
- manage reorder/remove actions
- invoke copy URL generation
- present replay controls/status
- coordinate with content scripts

## 11.5 No external API dependency

The prototype must not depend on external HTTP services.

---

## 12. Constraints and Assumptions

## 12.1 Technical constraints

- Must run as a browser extension in Chrome/Chromium and Firefox
- Must work on normal HTTP/HTTPS pages only
- Must use URL fragment as the only durable share artifact
- Must use text-only anchoring in prototype
- Must use compact base64 encoding with versioning

## 12.2 Assumptions

- Page content is mostly unchanged between capture and replay
- Browser selection APIs expose enough text continuity for intended selections
- URL length limits are a practical constraint and may cap the number/length of stored selections
- Style/inline DOM fragmentation can be normalized away sufficiently for prototype matching

## 12.3 Deferred/future requirements

Future extensions may include:

- DOM position hints as fallback anchors
- better support for dynamic/SPA content
- smarter ambiguity resolution
- additional playback modes
- comments/annotations
- export/import beyond URL fragments

---

## 13. Acceptance Criteria

## 13.1 Capture

1. On a supported HTTP/HTTPS page, when a user selects visible text and clicks the side-panel add button, the selection is stored and the native selection is cleared.
2. On a supported HTTP/HTTPS page, when a user selects visible text and uses the configured keyboard shortcut, the selection is stored and the native selection is cleared.
3. Empty or whitespace-only selections are not stored.

## 13.2 List management

4. Stored selections appear in the side panel as separate items.
5. A user can remove any item from the list.
6. A user can reorder items in the list.
7. The final encoded order matches the side-panel order at copy time.

## 13.3 URL generation

8. Clicking “Copy URL” copies a single URL containing exactly one extension-managed fragment.
9. The fragment is encoded using URL-safe base64 and includes a version indicator.
10. If the payload exceeds configured size limits, copy is blocked and the user sees an explanatory message.

## 13.4 Replay detection and resolution

11. When a page is opened with a valid extension fragment, the side panel detects it and presents replay controls.
12. The extension decodes the payload locally without network access.
13. For each fragment, matching uses normalized selected text with prefix/suffix disambiguation.
14. Fragments that cannot be uniquely matched are skipped.

## 13.5 Replay navigation

15. If at least one fragment matches, at most one fragment is highlighted at a time, and replay opens on the neutral intro slide (page untouched) before the first highlight.
16. Each active slide is stepped through in two phases: Next first shows the matched fragment with the spotlight blur applied (spotlight phase) and scrolls it into view, then on the next Next keeps the fragment highlighted but removes the blur (reveal phase), and only the next Next advances to the following fragment's spotlight phase; stepping Next from the last fragment's reveal phase lands on the neutral outro slide where the page returns to normal.
17. Clicking Prev is the exact reverse of Next: from a fragment's spotlight phase it reveals the previous fragment, from a reveal phase it re-applies the blur on the same fragment, and stepping Prev before the first fragment's spotlight phase lands on the neutral intro slide where the page returns to normal.
18. Prev is disabled only at the intro slide; at the first matched item's spotlight phase Prev is enabled and steps back to the intro slide.
19. Next is disabled only at the outro slide; at the last matched item's reveal phase Next is enabled and steps forward to the outro slide.

## 13.6 Tolerance behavior

20. Matching works across inline/style element boundaries for supported selections.
21. Matching tolerates punctuation and symbol differences according to the shared normalization rules, which **strip** all non-letter/non-digit/non-whitespace characters from both capture and replay text (e.g. `"C++"` → `"C"`); a selection of only punctuation/symbols normalizes to empty and is rejected.
22. Matching tolerates whitespace differences according to the shared normalization rules.

## 13.7 Failure behavior

23. Invalid or undecodable extension fragments do not crash the extension or page.
24. If no fragments match, no highlight is shown and replay controls are disabled or hidden with a visible status.
25. All core behavior works without any backend service.

## 13.8 Presentation mode

26. The three manifest commands (`capture_selection`, `navigate_presentation_prev`, `navigate_presentation_next`) are registered with their default bindings, and the in-page `Alt`/`Cmd` + `ArrowUp`/`ArrowDown` shortcuts drive Prev/Next while a replay sequence exists and focus is not in an editable field.
27. While a tab has an active replay sequence, a green "✓" badge is shown on the toolbar action; it is cleared when replay is cleared or decoding fails.
28. While a matched fragment is active in its spotlight phase, the rest of the page is de-emphasized with a spotlight blur; the blur is fully reverted in the slide's reveal phase, on the neutral intro/outro slides, and when replay is deactivated.

---

## 14. Edge Cases

The implementation must account for:

- repeated identical selected text on the same page
- selections with very short text requiring longer context for uniqueness
- selections spanning multiple inline elements
- selections including punctuation that may differ slightly on replay
- pages with large amounts of text and many repeated phrases
- stale links where some but not all fragments can still be matched
- fragment decode/version mismatch
- copy attempts when no selections have been stored

Recommended prototype behavior for no stored selections:

- disable “Copy URL” until at least one valid selection exists

---

## 15. Testing Requirements

## 15.1 Unit tests

Cover:

- normalization rules
- prefix/suffix minimization
- uniqueness/disambiguation logic
- binary/base64 encoding and decoding
- version handling
- oversized payload rejection

## 15.2 Integration tests

Cover:

- capture from content script to side panel
- keyboard shortcut add flow
- clear-selection behavior
- reorder/remove behavior
- copy URL output
- decode and replay on page reload/open

## 15.3 Cross-browser tests

Verify the happy path in:

- latest Chrome/Chromium target
- latest Firefox target

## 15.4 Fixture pages

Create test fixtures containing:

- repeated phrases
- nested styled text
- punctuation variations
- multi-paragraph selections
- ambiguous short strings

---

## 16. Delivery Plan

## 16.1 MVP slice 1: Capture and list

- side panel shell
- capture current selection
- store normalized text fragments
- list fragments
- remove/reorder support

## 16.2 MVP slice 2: Encoding and URL copy

- compact versioned payload
- base64 URL fragment generation
- copy URL
- payload size enforcement

## 16.3 MVP slice 3: Decode and replay

- fragment detection
- decode/validation
- page matching using prefix/suffix disambiguation
- Prev/Next controls
- single active highlight and scroll-into-view

## 16.4 MVP slice 4: Hardening

- browser packaging for Chrome/Firefox
- edge-case handling
- automated tests
- accessibility polish

---

## 17. Open Implementation Decisions

These do not block the prototype but must be resolved during design/implementation:

- exact binary payload layout
- exact URL fragment marker format
- exact normalization algorithm for punctuation tolerance
- exact maximum context window sizes during disambiguation
- exact maximum payload/URL size threshold
- exact side-panel reorder interaction pattern (drag-and-drop vs move up/down controls)

---

## 18. Recommended Conservative Defaults

Unless changed during implementation, use these defaults:

- URL-safe base64 without padding
- payload version `1`
- side panel as the only required primary UI
- keyboard shortcut plus side-panel add button for storing selections
- copy disabled when there are zero valid selections
- user-defined order is authoritative for replay
- unmatched fragments are silently skipped, with summary status shown in panel
- only one active highlight visible at a time
- no DOM-position fallback in prototype
- no network communication of any kind for core functionality
