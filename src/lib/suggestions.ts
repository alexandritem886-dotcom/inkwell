import type { Suggestion } from '../types';
import {
  MARKER_ATTR,
  escapeHtml,
  htmlToPlainText,
  stripMarkersHtml,
  textToHtml,
  textToInlineHtml,
} from './text';

export function markerHtml(token: string, innerHtml: string): string {
  return `<span ${MARKER_ATTR}="${escapeHtml(token)}">${innerHtml}</span>`;
}

function wrapMarker(token: string, el: Element, doc: Document): HTMLElement {
  const span = doc.createElement('span');
  span.setAttribute(MARKER_ATTR, token);
  span.innerHTML = el.innerHTML;
  return span;
}

export function unwrapMarkerInHtml(html: string, token?: string): string {
  if (!html.includes(MARKER_ATTR)) return html;
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html');
  const markers = Array.from(doc.body.querySelectorAll(`[${MARKER_ATTR}]`)).filter(
    (el) => !token || el.getAttribute(MARKER_ATTR) === token,
  );
  for (const el of markers) {
    const parent = el.parentNode;
    if (!parent) continue;
    while (el.firstChild) parent.insertBefore(el.firstChild, el);
    parent.removeChild(el);
  }
  return doc.body.innerHTML;
}

export function hasMarker(html: string, token: string): boolean {
  if (!token || !html.includes(MARKER_ATTR)) return false;
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html');
  return Array.from(doc.body.querySelectorAll(`[${MARKER_ATTR}]`)).some((el) => el.getAttribute(MARKER_ATTR) === token);
}

export function findMarkerText(html: string, token: string): string | null {
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html');
  const el = Array.from(doc.body.querySelectorAll(`[${MARKER_ATTR}]`)).find((n) => n.getAttribute(MARKER_ATTR) === token);
  return el ? (el as HTMLElement).innerText || el.textContent || '' : null;
}

export function replaceMarkerInHtml(html: string, token: string, replacementHtml: string): string | null {
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html');
  const el = Array.from(doc.body.querySelectorAll(`[${MARKER_ATTR}]`)).find((n) => n.getAttribute(MARKER_ATTR) === token);
  if (!el) return null;
  const tpl = doc.createElement('template');
  tpl.innerHTML = replacementHtml;
  el.parentNode?.replaceChild(tpl.content, el);
  return doc.body.innerHTML;
}

export function markerReplacementInner(suggestion: Pick<Suggestion, 'operation' | 'originalText' | 'suggestedText'>): string {
  if (suggestion.operation === 'append-after' && suggestion.suggestedText.trim()) {
    const base = suggestion.originalText.trim();
    return `${textToInlineHtml(base)}<br><br>${textToInlineHtml(suggestion.suggestedText)}`;
  }
  return textToInlineHtml(suggestion.suggestedText);
}

export function wholeReplacementHtml(suggestion: Pick<Suggestion, 'operation' | 'originalText' | 'suggestedText' | 'baseHtml'>): string {
  if (suggestion.operation === 'append-after') {
    const existing = htmlToPlainText(stripMarkersHtml(suggestion.baseHtml));
    return textToHtml(`${existing}\n\n${suggestion.suggestedText}`);
  }
  return textToHtml(suggestion.suggestedText);
}

export interface ApplyResult {
  ok: boolean;
  html?: string;
  error?: string;
}

/** Pure apply used by the Review Queue (and tests). Editor-applied suggestions use the live DOM path. */
export function applySuggestionToHtml(currentHtml: string, suggestion: Suggestion): ApplyResult {
  if (suggestion.operation === 'note') {
    return { ok: false, error: 'This is advisory feedback and cannot be applied to the manuscript.' };
  }
  if (suggestion.markerToken) {
    if (!hasMarker(currentHtml, suggestion.markerToken)) {
      return {
        ok: false,
        error: 'The selected passage has changed since this suggestion was created. Re-run the action on the current text.',
      };
    }
    const next = replaceMarkerInHtml(currentHtml, suggestion.markerToken, markerReplacementInner(suggestion));
    if (next === null) {
      return { ok: false, error: 'Could not locate the selected passage. Re-run the action.' };
    }
    return { ok: true, html: stripMarkersHtml(next) };
  }
  if (currentHtml !== suggestion.baseHtml) {
    return {
      ok: false,
      error: 'This chapter has changed since the suggestion was created. Re-run the action so it reflects your latest draft.',
    };
  }
  return { ok: true, html: wholeReplacementHtml(suggestion) };
}

export { wrapMarker };
