#!/usr/bin/env node
/**
 * Firefox manual verification helper.
 * Prints the web-ext run command and manual checklist tied to spec ACs.
 * Run: npm run verify:firefox
 */

import { existsSync } from "fs";
import { resolve } from "path";

const DIST = resolve("dist/firefox");

if (!existsSync(DIST)) {
  console.error("ERROR: dist/firefox not found. Run 'npm run build:firefox' first.");
  process.exit(1);
}

console.log(`
==========================================================================
  Firefox Manual Verification Checklist
  (Playwright cannot load MV3 unpacked extensions in Firefox — manual only)
==========================================================================

STEP 1 — Start the fixture HTTP server (in a separate terminal):
  node -e "
    const http = require('http');
    const fs = require('fs');
    const html = fs.readFileSync('test/e2e/fixtures/replay-test-page.html','utf8');
    http.createServer((_,r)=>{r.writeHead(200,{'Content-Type':'text/html'});r.end(html)}).listen(7777,'127.0.0.1');
    console.log('Fixture server: http://127.0.0.1:7777/fixture.html');
  "

STEP 2 — Load the extension in Firefox:
  npx web-ext run --source-dir=dist/firefox --firefox-profile=ff-verify-profile

  (Or: Firefox > about:debugging > This Firefox > Load Temporary Add-on > select dist/firefox/manifest.json)

STEP 3 — Walk through the checklist below. Tick each box when verified.

--------------------------------------------------------------------------
  CAPTURE FLOW (spec 15.3, AC-001 to AC-010)
--------------------------------------------------------------------------

[ ] 1. Navigate to http://127.0.0.1:7777/fixture.html
[ ] 2. Open the sidebar: View > Sidebar > URL Highlight Replay
       (or click the sidebar button in the toolbar)
[ ] 3. Select "quick brown fox" in the first paragraph
       Press Ctrl+Shift+H — verify "Selection stored" appears in the panel
[ ] 4. Select "second paragraph" in the second paragraph
       Press Ctrl+Shift+H — verify second item appears in the panel
[ ] 5. Select "Third paragraph" in the third paragraph
       Press Ctrl+Shift+H — verify third item appears in the panel
[ ] 6. Click the UP arrow on the second item — verify it moves up
[ ] 7. Click Copy URL — verify "URL copied!" status appears

--------------------------------------------------------------------------
  REPLAY FLOW (spec 15.3, AC-011 to AC-024)
--------------------------------------------------------------------------

[ ] 8.  Open a new tab and paste the copied URL — press Enter
[ ] 9.  Verify: the first matched selection is highlighted in yellow
        (exactly ONE <mark class="anchar-highlight-active"> element)
[ ] 10. Open the sidebar in this tab
[ ] 11. Verify: replay status shows "X of Y selections matched"
[ ] 12. Verify: Prev button is disabled, Next button is enabled
[ ] 13. Click Next — verify the second highlight appears (previous mark removed)
[ ] 14. Click Next again — verify the third highlight appears
[ ] 15. Verify: Next button is now disabled (at last item)
[ ] 16. Click Prev — verify the second highlight appears
[ ] 17. Verify: scroll follows the highlight into view

--------------------------------------------------------------------------
  ZERO-MATCH UX (AC-024)
--------------------------------------------------------------------------

[ ] 18. Paste the copied URL but edit the hash to corrupt it
        (change a character in the h1= payload)
[ ] 19. Verify: no yellow highlight appears
[ ] 20. Open the sidebar — verify error message "Fragment could not be decoded"
        OR "No selections could be resolved" and Prev/Next are hidden

--------------------------------------------------------------------------
  RESULT
--------------------------------------------------------------------------

PASS: All boxes ticked? Story 06 Firefox manual smoke: PASS
FAIL: Any box fails? File an issue and note which AC failed.

==========================================================================
`);
