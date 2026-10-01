// Milkdown used to write an empty paragraph as a literal `<br />` line (its
// "preserve empty line" plugin). That isn't plain markdown — other renderers
// print it as text — so lines holding only a `<br />` are dropped, both when
// loading/saving in the editor and when rendering notes saved that way.
// Fenced code is left alone: a `<br />` there is real content.
export function stripBrPlaceholders(markdown) {
  if (!markdown) return markdown;
  let fenced = false;
  const out = [];
  for (const line of markdown.split('\n')) {
    if (/^\s*(```|~~~)/.test(line)) fenced = !fenced;
    if (!fenced && /^\s*<br\s*\/?\s*>\s*$/i.test(line)) continue;
    // Dropping a placeholder (or an emptied paragraph) leaves a run of blank
    // lines, which markdown treats as one separator anyway — keep just one.
    if (!fenced && line.trim() === '' && out.length && out[out.length - 1].trim() === '') continue;
    out.push(line);
  }
  return out.join('\n');
}
