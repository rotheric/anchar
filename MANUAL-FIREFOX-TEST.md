# Firefox Manual Verification Checklist

Playwright cannot load MV3 unpacked extensions in Firefox, so the full
extension flow is verified manually using `web-ext run`.

Run `npm run verify:firefox` to print this checklist with setup instructions,
or follow the steps below directly.

## Setup

**1. Build the Firefox extension:**

```
npm run build:firefox
```

**2. Run the fixture server** (in a separate terminal):

```
node -e "
  const http = require('http');
  const fs = require('fs');
  const html = fs.readFileSync('test/e2e/fixtures/replay-test-page.html','utf8');
  http.createServer((_,r)=>{ r.writeHead(200,{'Content-Type':'text/html'}); r.end(html); }).listen(7777,'127.0.0.1');
  console.log('Fixture server: http://127.0.0.1:7777/fixture.html');
"
```

**3. Load the extension in Firefox:**

```
npx web-ext run --source-dir=dist/firefox --firefox-profile=ff-verify-profile
```

Or: Firefox > `about:debugging` > This Firefox > Load Temporary Add-on > select `dist/firefox/manifest.json`

---

## Capture Flow

- [ ] **AC-001** Navigate to `http://127.0.0.1:7777/fixture.html`. Page loads correctly with three paragraphs visible.

- [ ] **AC-002** Open the sidebar: View > Sidebar > URL Highlight Replay (or click the toolbar button). The sidebar panel appears showing an empty list and "Capture selection" button.

- [ ] **AC-003** Select the text "quick brown fox" in the first paragraph. Press **Ctrl+Shift+H**. The sidebar shows "Selection stored" status and one item appears in the list.

- [ ] **AC-004** Select "second paragraph" in the second paragraph. Click the **Capture selection** button in the sidebar. A second item appears in the list. The native text selection is cleared after capture.

- [ ] **AC-005** Select "Third paragraph" in the third paragraph. Press **Ctrl+Shift+H**. A third item appears in the list. The sidebar now shows three entries.

- [ ] **AC-006** Click the **↑** (Move Up) button on the second item. The item moves to position one. The list order updates visually.

- [ ] **AC-007** Click the **✕** (Remove) button on any item. The item is removed. The remaining items renumber correctly.

- [ ] **AC-008** Add two more selections so the list has at least two items. Click **Copy URL**. The status shows "URL copied!". The clipboard contains a URL ending with `#h1=`.

---

## Replay Flow

- [ ] **AC-011** Open a new tab. Paste the copied URL and press Enter. The page loads. Within ~500 ms, exactly **one** `<mark class="anchar-highlight-active">` element is visible, highlighted in yellow.

- [ ] **AC-012** Open the sidebar in this tab. The replay status shows "X of Y selections matched" (numbers depend on how many were captured and are present on the page).

- [ ] **AC-015** Inspect the DOM (DevTools > Elements). Confirm there is exactly one `mark.anchar-highlight-active` element.

- [ ] **AC-016** Click **Next →** in the sidebar. The next selection is highlighted. The previous yellow mark is removed. The highlight scrolls into view.

- [ ] **AC-017** Click **← Prev** in the sidebar. The previous selection is highlighted. The highlight scrolls into view.

- [ ] **AC-018** Navigate back to the first item (Prev until disabled). Confirm the **← Prev** button is visually disabled and unclickable.

- [ ] **AC-019** Navigate to the last item (Next until disabled). Confirm the **Next →** button is visually disabled and unclickable.

---

## Error / Edge Cases

- [ ] **AC-023** Paste the copied URL into the address bar but corrupt the fragment (change one character in the `h1=` payload). Press Enter. No yellow highlight appears. The sidebar shows "Fragment could not be decoded — invalid or corrupt link" or similar error message.

- [ ] **AC-024** Navigate to `http://127.0.0.1:7777/fixture.html` (no fragment). Open the sidebar. No replay controls (Prev/Next) are visible. The status area is empty or shows the capture UI only.

---

## Result

**PASS:** All checkboxes ticked — Firefox manual smoke: PASS. Note the date and Firefox version in the verification record.

**FAIL:** Any checkbox fails — file an issue noting which AC failed and the Firefox version.
