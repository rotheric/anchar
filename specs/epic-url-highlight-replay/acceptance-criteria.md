# Acceptance Criteria: url-highlight-replay

Source: spec.md section 13. Each criterion is expressed as: given state + triggering action → observable outcome + measurable pass/fail check.

---

## AC-001 — Capture via side-panel button clears native selection

**Given** a supported HTTP/HTTPS page with visible text selected by the user  
**When** the user clicks the side-panel "Add" button  
**Then** `SelectionItem` is appended to the capture list AND `window.getSelection().toString()` on the content page returns `""` (empty string)  
**Pass** list length increases by 1; `getSelection().toString() === ""`  
**Fail** list unchanged or selection remains non-empty

---

## AC-002 — Capture via keyboard shortcut clears native selection

**Given** a supported HTTP/HTTPS page with visible text selected  
**When** the user triggers the configured keyboard shortcut command  
**Then** `SelectionItem` is appended to the capture list AND `window.getSelection().toString()` returns `""`  
**Pass** list length increases by 1; `getSelection().toString() === ""`  
**Fail** list unchanged or selection remains

---

## AC-003 — Empty or whitespace-only selections are rejected

**Given** a supported page where the user has made an empty selection or a selection that normalizes to empty (whitespace only)  
**When** the user attempts to store the selection (button or shortcut)  
**Then** no `SelectionItem` is added to the list and the side panel shows a rejection status message  
**Pass** list length unchanged; status area contains rejection text  
**Fail** item added or no status shown

---

## AC-004 — Stored selections appear as separate items in the side panel

**Given** the user has stored N selections (N ≥ 2)  
**When** the side panel is open  
**Then** exactly N list items are rendered, each showing a text preview derived from `displayText`  
**Pass** DOM item count equals N  
**Fail** fewer items rendered or items merged

---

## AC-005 — Any stored item can be removed from the list

**Given** the capture list contains at least one `SelectionItem`  
**When** the user clicks the remove control for item at index I  
**Then** the item at index I is removed; remaining items shift to fill the gap; list length decreases by 1  
**Pass** list length = original − 1; removed item's id absent from list  
**Fail** list length unchanged or wrong item removed

---

## AC-006 — Items can be reordered in the list

**Given** the capture list contains at least two `SelectionItem` entries  
**When** the user uses the reorder controls (up/down buttons) to move an item  
**Then** the item's position in the list changes to the new index; `userOrder` fields reflect the new sequence  
**Pass** rendered order matches updated `userOrder`  
**Fail** order unchanged after interaction

---

## AC-007 — Encoded fragment order matches side-panel order at copy time

**Given** the capture list has been reordered by the user  
**When** the user clicks "Copy URL" and the URL is decoded  
**Then** the decoded fragment sequence matches the side-panel order at the moment of copy, not the original capture order  
**Pass** decoded fragment texts match panel order exactly  
**Fail** decoded order differs from panel order

---

## AC-008 — "Copy URL" writes a URL with exactly one extension-managed fragment

**Given** the capture list contains at least one valid `SelectionItem`  
**When** the user clicks "Copy URL"  
**Then** the clipboard receives a string of the form `<baseUrl>#<marker><payload>` containing exactly one `#` that is the extension-managed fragment  
**Pass** clipboard URL has exactly one `#`; fragment starts with the extension marker (e.g. `h1=`)  
**Fail** multiple `#` characters or no fragment

---

## AC-009 — Fragment is URL-safe base64 with version indicator

**Given** the clipboard URL produced by AC-008  
**When** the fragment (after stripping the marker) is inspected  
**Then** it contains only URL-safe base64 characters (`A-Z a-z 0-9 - _`), no `=` padding, and decoding the binary reveals a version byte equal to `1`  
**Pass** regex `/^[A-Za-z0-9_-]+$/` matches; decoded byte[0] === 1  
**Fail** padding present, invalid characters, or wrong version byte

---

## AC-010 — Oversized payload blocks copy with an explanatory message

**Given** the user has stored enough selections that the encoded payload exceeds the configured URL size limit (~8 KB total URL / ~6 KB fragment budget)  
**When** the user clicks "Copy URL"  
**Then** the clipboard is NOT written; the side panel displays an actionable error message explaining the payload is too large  
**Pass** clipboard unchanged; status area contains size-limit error text  
**Fail** oversized URL written to clipboard or no error shown

---

## AC-011 — Fragment detected on page load triggers replay controls

**Given** a page is opened whose URL fragment matches the extension marker format  
**When** the page and content script finish loading  
**Then** the side panel displays replay controls (Prev and Next buttons) and a status message indicating replay data was detected  
**Pass** Prev and Next buttons present in DOM; status mentions replay/detected  
**Fail** controls absent or no detection status

---

## AC-012 — Payload is decoded locally without network access

**Given** the extension decodes a URL fragment during replay  
**When** the decode pipeline runs  
**Then** no outbound HTTP/HTTPS requests are made; the decoded `SelectionItem` data is available in memory  
**Pass** network request log is empty during decode; data available  
**Fail** any external request observed

---

## AC-013 — Matching uses normalized text with prefix/suffix disambiguation

**Given** a decoded fragment with `selectedTextNormalized`, `prefixContextNormalized`, `suffixContextNormalized`  
**When** the replay resolver searches the normalized page text  
**Then** it finds candidate occurrences of `selectedTextNormalized`, filters by prefix/suffix context, and selects the occurrence where the surrounding normalized text matches prefix and suffix  
**Pass** resolver returns the occurrence whose surrounding context matches; unit test with known page text and context passes  
**Fail** resolver ignores context or uses un-normalized text

---

## AC-014 — Unmatched fragments are skipped and do not block replay

**Given** a decoded payload where one or more fragments cannot be uniquely resolved  
**When** the replay sequence is built  
**Then** unmatched fragments are excluded from the replay sequence; matched fragments form a contiguous navigable sequence; the side panel shows "X of Y selections matched"  
**Pass** replay sequence length = count of matched items; status shows X/Y  
**Fail** replay errors out or matched items are also blocked

---

## AC-015 — Exactly one fragment is highlighted at a time when a match exists

**Given** the replay sequence contains at least one matched item and navigation has started  
**When** the active replay item is set  
**Then** exactly one highlight element is present on the page; all other previously active highlights are removed  
**Pass** `document.querySelectorAll('.anchar-highlight-active').length === 1`  
**Fail** zero or more than one active highlight

---

## AC-016 — Next advances highlight and scrolls it into view

**Given** the active replay item is at index I (not the last)  
**When** the user clicks the Next button  
**Then** the highlight moves to item at index I+1; the new item is scrolled into view  
**Pass** active highlight DOM node matches fragment at I+1; `IntersectionObserver` or `getBoundingClientRect` confirms visibility  
**Fail** highlight unchanged or wrong item highlighted

---

## AC-017 — Prev moves highlight to the previous item and scrolls it into view

**Given** the active replay item is at index I (not the first, I ≥ 1)  
**When** the user clicks the Prev button  
**Then** the highlight moves to item at index I−1; the new item is scrolled into view  
**Pass** active highlight DOM node matches fragment at I−1; item in viewport  
**Fail** highlight unchanged or wrong item highlighted

---

## AC-018 — Prev is disabled at the first matched item

**Given** the active replay item is the first item in the matched sequence (index 0)  
**When** the side panel is rendered  
**Then** the Prev button has the `disabled` attribute or `aria-disabled="true"` and does not respond to clicks  
**Pass** `prevButton.disabled === true`; click does not change active index  
**Fail** Prev button is enabled or active index changes below 0

---

## AC-019 — Next is disabled at the last matched item

**Given** the active replay item is the last item in the matched sequence  
**When** the side panel is rendered  
**Then** the Next button has the `disabled` attribute or `aria-disabled="true"` and does not respond to clicks  
**Pass** `nextButton.disabled === true`; click does not change active index  
**Fail** Next button is enabled or wraps around

---

## AC-020 — Matching works across inline/style element boundaries

**Given** a selection that spans inline elements (e.g. `<a>`, `<strong>`, `<span>`) such that the raw DOM text nodes are split  
**When** the normalization pipeline flattens the page text and the resolver searches  
**Then** the selection is matched as if the text were continuous, ignoring element boundaries  
**Pass** property test: normalized text of `"<strong>foo</strong> bar"` equals `"foo bar"`; resolver finds "foo bar" as a single span  
**Fail** resolver splits at element boundaries and fails to match

---

## AC-021 — Matching tolerates punctuation differences per shared normalization rules

**Given** a captured selection whose normalized text has punctuation folded (e.g. `"don't"` → `"dont"`)  
**When** the replay page has slight punctuation variation (e.g. curly apostrophe vs straight)  
**Then** the resolver still finds the match because both sides apply the same normalization  
**Pass** property test: normalize(text_with_curly_apostrophe) equals normalize(text_with_straight_apostrophe)  
**Fail** resolver returns no match due to punctuation difference

---

## AC-022 — Matching tolerates whitespace differences per shared normalization rules

**Given** captured text where whitespace was produced by DOM segmentation (multiple spaces, newlines, tabs)  
**When** normalization collapses runs of whitespace to a single space  
**Then** the resolver finds the match on a page where whitespace layout differs from capture time  
**Pass** property test: normalize("foo \n bar") equals "foo bar"; resolver finds "foo bar"  
**Fail** whitespace differences cause match failure

---

## AC-023 — Invalid or undecodable fragments do not crash the extension or page

**Given** a URL whose fragment starts with the extension marker but contains corrupted or malformed base64 or binary data  
**When** the extension attempts to decode the payload  
**Then** the extension recovers gracefully: page state is unchanged, no JavaScript exception escapes to the page, and the side panel shows a decode-error status  
**Pass** `window.onerror` not triggered; page DOM unchanged; status contains error text  
**Fail** extension throws an uncaught error or modifies page DOM

---

## AC-024 — Zero-match case disables replay controls and shows status

**Given** a valid extension fragment is decoded but none of its fragments can be matched on the current page  
**When** replay resolution completes  
**Then** no highlight is shown on the page; Prev and Next buttons are disabled or hidden; the side panel shows "No selections could be resolved on this page"  
**Pass** no highlight elements in DOM; both buttons disabled; status text present  
**Fail** buttons active or highlight shown with no match

---

## AC-025 — All core behavior works without any backend service

**Given** the extension is installed and network access is fully blocked (offline mode)  
**When** the user performs the full capture → copy URL → open URL → replay sequence  
**Then** every step completes successfully using only local browser resources  
**Pass** end-to-end test passes with network disabled in Playwright; no fetch/XHR calls recorded  
**Fail** any step fails due to network unavailability
