// [[Note title]] / [[Note title|shown text]] links between notes, kept as
// plain text in the markdown body (so the backend, search and every other
// markdown renderer keep working). Resolution is by title, case-insensitive,
// against the notes already cached locally (see useNotesIndex).
import { visit, SKIP } from 'unist-util-visit';

const FENCE = /^\s*(```|~~~)/;
// [[target]] or [[target|alias]]; no brackets/newlines inside.
const wikiRe = () => /\[\[([^[\]\n|]+?)(?:\|([^[\]\n]*))?\]\]/g;

export const titleKey = (s) => String(s || '').trim().replace(/\s+/g, ' ').toLowerCase();

// The editors' markdown serializers escape brackets (`\[\[Title]]`). Text
// typed as [[Title]] must be stored as typed, so escapes around a
// wiki link are removed before saving and before parsing. Fenced code is
// left untouched. Safe to apply repeatedly.
export function unescapeWikiLinks(md) {
  if (!md || !md.includes('[')) return md;
  let fenced = false;
  return md.split('\n').map((line) => {
    if (FENCE.test(line)) { fenced = !fenced; return line; }
    if (fenced) return line;
    return line.replace(/\\?\[\\?\[([^[\]\n]+?)\\?\]\\?\]/g, (_m, inner) => '[[' + inner.replace(/\\([\\`*_{}()#+\-.!|<>~])/g, '$1') + ']]');
  }).join('\n');
}

function withoutCode(md) {
  return md.replace(/(```|~~~)[\s\S]*?(\1|$)/g, ' ').replace(/`[^`\n]*`/g, ' ');
}

// Lower-cased titles a note links to.
export function extractTargets(md) {
  if (!md || !md.includes('[')) return [];
  const text = withoutCode(unescapeWikiLinks(md));
  const out = [];
  for (const m of text.matchAll(wikiRe())) out.push(titleKey(m[1]));
  return out;
}

// Notes (from `index`) that link to the note with this id/title.
export function findBacklinks(index, noteId, title) {
  const key = titleKey(title);
  if (!key) return [];
  return index
    .filter((n) => n.id !== noteId && extractTargets(n.note).includes(key))
    .sort((a, b) => new Date(b.updated_at || 0) - new Date(a.updated_at || 0));
}

// First note wins when titles collide; the note being viewed isn't special.
export function buildTitleMap(index) {
  const map = new Map();
  for (const n of index) {
    const k = titleKey(n.title);
    if (k && !map.has(k)) map.set(k, n.id);
  }
  return map;
}

// remark plugin: text `[[Title]]` → link to /notes/<id>, or a muted span
// when no note has that title. Only text nodes are visited, so code is
// never touched, and text already inside a link is skipped.
export function remarkWikiLinks({ titleMap }) {
  return (tree) => {
    visit(tree, 'text', (node, index, parent) => {
      if (!parent || index == null || parent.type === 'link' || parent.type === 'linkReference') return undefined;
      if (!node.value.includes('[[')) return undefined;
      const parts = [];
      let last = 0;
      for (const m of node.value.matchAll(wikiRe())) {
        if (m.index > last) parts.push({ type: 'text', value: node.value.slice(last, m.index) });
        const title = m[1].trim();
        const label = (m[2] ?? '').trim() || title;
        const id = titleMap.get(titleKey(title));
        parts.push(id != null
          ? { type: 'link', url: '/notes/' + encodeURIComponent(id), data: { hProperties: { className: ['wikilink'] } }, children: [{ type: 'text', value: label }] }
          : { type: 'emphasis', data: { hName: 'span', hProperties: { className: ['wikilink-missing'] } }, children: [{ type: 'text', value: label }] });
        last = m.index + m[0].length;
      }
      if (!parts.length) return undefined;
      if (last < node.value.length) parts.push({ type: 'text', value: node.value.slice(last) });
      parent.children.splice(index, 1, ...parts);
      return [SKIP, index + parts.length];
    });
  };
}
