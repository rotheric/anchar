/**
 * FIXTURE-05-001: Static HTML fixtures for replay resolver and highlight renderer tests.
 * All pages use simple inline elements and repeated phrases to exercise disambiguation.
 */

/** Simple page with unique selections — no disambiguation needed. */
export const SIMPLE_PAGE = `<!DOCTYPE html>
<html><body>
<p id="p1">The quick brown fox jumps over the lazy dog.</p>
<p id="p2">A second paragraph with different content here.</p>
<p id="p3">Third paragraph rounds out this test page nicely.</p>
</body></html>`;

/** Page with repeated phrase requiring prefix/suffix disambiguation. */
export const REPEATED_PHRASE_PAGE = `<!DOCTYPE html>
<html><body>
<p id="p1">The quick brown fox is very quick and nimble.</p>
<p id="p2">Another quick brown fox appears in the second paragraph.</p>
<p id="p3">Final paragraph does not repeat the phrase at all.</p>
</body></html>`;

/** Page with inline elements (simulates <strong>, <em>, <a>). */
export const INLINE_ELEMENTS_PAGE = `<!DOCTYPE html>
<html><body>
<p id="p1">Hello <strong>world</strong> and <em>beyond</em> the horizon.</p>
<p id="p2">A <a href="#">link</a> in the middle of text content here.</p>
<p id="p3">Plain text without any inline elements at all on this line.</p>
</body></html>`;

/** Page where some selections are stale (not present in page text). */
export const PARTIAL_STALE_PAGE = `<!DOCTYPE html>
<html><body>
<p id="p1">This text is still here and can be matched correctly.</p>
<p id="p2">This paragraph has been substantially modified since capture.</p>
<p id="p3">Another matchable paragraph with consistent content here.</p>
</body></html>`;

/** Page with zero matchable content for given fragments. */
export const ZERO_MATCH_PAGE = `<!DOCTYPE html>
<html><body>
<p id="p1">Completely unrelated content that does not match anything.</p>
<p id="p2">Nothing here corresponds to any of the captured selections.</p>
</body></html>`;

/** Page with punctuation variants. */
export const PUNCTUATION_PAGE = `<!DOCTYPE html>
<html><body>
<p id="p1">It's a wonderful day — truly remarkable weather today.</p>
<p id="p2">The well-known author wrote: "A journey of a thousand miles."</p>
</body></html>`;
