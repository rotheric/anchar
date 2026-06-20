# Browser Extension Prototype Specification: URL-Fragment Text Highlight Replay

## 1. Summary

Build a cross-browser prototype extension for **Chrome/Chromium** and **Firefox** that lets a user:

1. select arbitrary text on normal HTTP/HTTPS web pages,
2. store multiple non-consecutive selections in an ordered list,
3. generate a single shareable URL whose **fragment** (`#...`) encodes all stored selections,
4. open that URL later and have the extension detect the fragment,
5. replay the selections one at a time using **Prev** and **Next** controls, with only the active selection highlighted and scrolled into view.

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
6. Extension displays replay controls
7. User clicks **Next** or **Prev**
8. Extension scrolls the active match into view
9. Extension highlights only the active matched fragment
10. Buttons are disabled at the sequence edges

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

### 5.1.2 Keyboard shortcut

The extension must support a keyboard shortcut that stores the current page selection, equivalent to the side-panel store action.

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

If uniqueness cannot be achieved within configured maximum context limits, the extension may still store the fragment but must mark it internally as lower-confidence or show a warning in the panel.

For the prototype, link generation may still proceed.

## 5.4.4 Compactness

The implementation should prioritize compact context lengths over human readability.

---

## 5.5 Text normalization and matching

## 5.5.1 Matching policy

Replay matching must use **exact normalized text matching** with prefix/suffix disambiguation.

## 5.5.2 Normalization requirements

Normalization must make matching tolerant to:

- punctuation variation
- style/formatting element boundaries
- whitespace differences caused by DOM segmentation

At minimum, normalization must:

- collapse runs of whitespace
- trim leading/trailing whitespace
- flatten text across inline/style DOM boundaries into a continuous searchable representation
- ignore or normalize punctuation sufficiently to tolerate punctuation differences between capture and replay

The prototype must document the exact normalization rules in code and tests so capture and replay use the same normalization pipeline.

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

At any time, only **one** matched fragment may be highlighted.

When the active replay item changes, the extension must:

- remove or deactivate the previous highlight
- activate the new highlight
- scroll the active match into view

## 5.6.4 Edge behavior

- **Prev** must be disabled on the first matched item
- **Next** must be disabled on the last matched item

## 5.6.5 Unmatched item behavior

If a fragment cannot be matched during replay, the extension must **skip it** and continue building/using the sequence from matched items only.

This must not block replay of other fragments.

## 5.6.6 No-match case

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

## 8.3 Highlight rendering

The active replay selection must be visibly highlighted on the page.

Prototype requirement:

- a clear visual distinction that is easy to detect after scroll

Only the currently active replay target is highlighted.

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

- mark it unmatched
- skip it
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

15. If at least one fragment matches, exactly one fragment is highlighted at a time.
16. Clicking Next advances to the next matched fragment, highlights it, and scrolls it into view.
17. Clicking Prev moves to the previous matched fragment, highlights it, and scrolls it into view.
18. Prev is disabled at the first matched item.
19. Next is disabled at the last matched item.

## 13.6 Tolerance behavior

20. Matching works across inline/style element boundaries for supported selections.
21. Matching tolerates punctuation differences according to the shared normalization rules.
22. Matching tolerates whitespace differences according to the shared normalization rules.

## 13.7 Failure behavior

23. Invalid or undecodable extension fragments do not crash the extension or page.
24. If no fragments match, no highlight is shown and replay controls are disabled or hidden with a visible status.
25. All core behavior works without any backend service.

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
