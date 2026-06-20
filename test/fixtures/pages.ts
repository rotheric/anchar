/** FIXTURE-02-001: Static HTML fixtures for selection capture unit and integration tests. */

export const SIMPLE_PARAGRAPH = `
<p id="p1">The quick brown fox jumps over the lazy dog.</p>
`;

export const REPEATED_PHRASE = `
<p id="p1">The quick brown fox is quick and agile.</p>
<p id="p2">The quick brown fox is not slow at all.</p>
`;

export const NESTED_INLINE = `
<p id="p1">Hello <strong>world</strong> and <em>beyond</em> the horizon.</p>
`;

export const PUNCTUATION_VARIANTS = `
<p id="p1">It’s a wonderful day — truly great.</p>
<p id="p2">It's another day - also great.</p>
`;

export const MULTI_PARAGRAPH = `
<p id="p1">First paragraph with some text here.</p>
<p id="p2">Second paragraph with more content to read.</p>
<p id="p3">Third paragraph that rounds out the article nicely.</p>
`;

export const WHITESPACE_HEAVY = `
<p id="p1">Word1   Word2\t\tWord3\n\nWord4</p>
`;
