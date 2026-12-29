export function uid(prefix = ''): string {
  const raw =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  return prefix ? `${prefix}_${raw}` : raw;
}

export function todayKey(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDays(date: Date, days: number): Date {
  const d = new Date(date);
  d.setDate(d.getDate() + days);
  return d;
}

export function countWords(text: string): number {
  if (!text) return 0;
  const matches = text.match(/[\p{L}\p{N}]+(?:['’\-][\p{L}\p{N}]+)*/gu);
  return matches ? matches.length : 0;
}

export function splitWords(text: string): string[] {
  if (!text) return [];
  return text.match(/[\p{L}\p{N}]+(?:['’\-][\p{L}\p{N}]+)*/gu) ?? [];
}

export function readingMinutes(words: number): number {
  return Math.max(1, Math.round(words / 230));
}

export function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

export function hashString(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const ALLOWED_TAGS = new Set([
  'P',
  'DIV',
  'BR',
  'B',
  'STRONG',
  'I',
  'EM',
  'U',
  'S',
  'STRIKE',
  'H2',
  'H3',
  'BLOCKQUOTE',
  'UL',
  'OL',
  'LI',
  'SPAN',
]);

const BLOCKED_TAGS = new Set([
  'SCRIPT',
  'STYLE',
  'IFRAME',
  'OBJECT',
  'EMBED',
  'LINK',
  'META',
  'SVG',
  'MATH',
  'TEMPLATE',
  'NOSCRIPT',
]);

export const MARKER_ATTR = 'data-inkwell-marker';

function cleanNode(node: Node, doc: Document): Node | null {
  if (node.nodeType === Node.TEXT_NODE) return doc.createTextNode(node.nodeValue ?? '');
  if (node.nodeType !== Node.ELEMENT_NODE) return null;
  const el = node as HTMLElement;
  const tag = el.tagName.toUpperCase();
  if (BLOCKED_TAGS.has(tag)) return null;
  if (tag === 'SPAN') {
    const token = el.getAttribute(MARKER_ATTR);
    if (!token) {
      const frag = doc.createDocumentFragment();
      el.childNodes.forEach((child) => {
        const cleaned = cleanNode(child, doc);
        if (cleaned) frag.appendChild(cleaned);
      });
      return frag;
    }
    const span = doc.createElement('span');
    span.setAttribute(MARKER_ATTR, token);
    el.childNodes.forEach((child) => {
      const cleaned = cleanNode(child, doc);
      if (cleaned) span.appendChild(cleaned);
    });
    return span;
  }
  if (!ALLOWED_TAGS.has(tag)) {
    const frag = doc.createDocumentFragment();
    el.childNodes.forEach((child) => {
      const cleaned = cleanNode(child, doc);
      if (cleaned) frag.appendChild(cleaned);
    });
    return frag;
  }
  const out = doc.createElement(tag.toLowerCase());
  el.childNodes.forEach((child) => {
    const cleaned = cleanNode(child, doc);
    if (cleaned) out.appendChild(cleaned);
  });
  return out;
}

export function sanitizeHtml(html: string): string {
  if (!html) return '';
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html');
  const container = doc.createElement('div');
  doc.body.childNodes.forEach((child) => {
    const cleaned = cleanNode(child, doc);
    if (cleaned) container.appendChild(cleaned);
  });
  return container.innerHTML;
}

function stripNodeMarkers(root: ParentNode): void {
  root.querySelectorAll(`[${MARKER_ATTR}]`).forEach((el) => {
    const parent = el.parentNode;
    if (!parent) return;
    while (el.firstChild) parent.insertBefore(el.firstChild, el);
    parent.removeChild(el);
  });
}

export function stripMarkersHtml(html: string): string {
  if (!html || !html.includes(MARKER_ATTR)) return html;
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html');
  stripNodeMarkers(doc.body);
  return doc.body.innerHTML;
}

export function stripMarkersText(text: string): string {
  return text;
}

function isBlockElement(node: Node): boolean {
  if (node.nodeType !== Node.ELEMENT_NODE) return false;
  const tag = (node as HTMLElement).tagName.toUpperCase();
  return ['P', 'DIV', 'H2', 'H3', 'H4', 'H1', 'BLOCKQUOTE', 'LI', 'PRE', 'SECTION'].includes(tag);
}

function inlineText(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE) return node.nodeValue ?? '';
  if (node.nodeType !== Node.ELEMENT_NODE) return '';
  const el = node as HTMLElement;
  const tag = el.tagName.toUpperCase();
  if (tag === 'BR') return '\n';
  if (tag === 'SCRIPT' || tag === 'STYLE') return '';
  let out = '';
  el.childNodes.forEach((child) => {
    out += inlineText(child);
  });
  return out;
}

export function htmlToPlainText(html: string): string {
  if (!html) return '';
  if (!/<[a-z!/][\s\S]*>/i.test(html)) return html.replace(/\r\n/g, '\n').trim();
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html');
  const blocks: string[] = [];
  let buffer = '';
  const flush = () => {
    const t = buffer.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
    if (t) blocks.push(t);
    buffer = '';
  };
  Array.from(doc.body.childNodes).forEach((node) => {
    if (isBlockElement(node)) {
      flush();
      const text = inlineText(node).replace(/[ \t]+\n/g, '\n').trim();
      if (text) blocks.push(text);
    } else if (node.nodeType === Node.ELEMENT_NODE && (node as HTMLElement).tagName === 'UL') {
      flush();
      Array.from(node.childNodes).forEach((li) => {
        if (li.nodeType === Node.ELEMENT_NODE) {
          const t = inlineText(li).trim();
          if (t) blocks.push(t);
        }
      });
    } else if (node.nodeType === Node.ELEMENT_NODE && (node as HTMLElement).tagName === 'OL') {
      flush();
      Array.from(node.childNodes).forEach((li, idx) => {
        if (li.nodeType === Node.ELEMENT_NODE) {
          const t = inlineText(li).trim();
          if (t) blocks.push(`${idx + 1}. ${t}`);
        }
      });
    } else {
      buffer += inlineText(node);
    }
  });
  flush();
  return blocks.join('\n\n').replace(/\n{3,}/g, '\n\n').trim();
}

export function htmlToText(html: string): string {
  return htmlToPlainText(stripMarkersHtml(html));
}

export function textToInlineHtml(text: string): string {
  return escapeHtml(text.replace(/\r\n/g, '\n')).replace(/\n/g, '<br>');
}

export function textToHtml(text: string): string {
  const normalized = text.replace(/\r\n/g, '\n').replace(/\u00a0/g, ' ').trim();
  if (!normalized) return '';
  return normalized
    .split(/\n\s*\n+/)
    .map((p) => `<p>${escapeHtml(p).replace(/\n/g, '<br>')}</p>`)
    .join('');
}

export function excerpt(htmlOrText: string, max = 150): string {
  const plain = /<[a-z!/][\s\S]*>/i.test(htmlOrText) ? htmlToPlainText(htmlOrText) : htmlOrText;
  const clean = plain.replace(/\s+/g, ' ').trim();
  if (clean.length <= max) return clean;
  return `${clean.slice(0, max).trimEnd()}…`;
}

export function formatNumber(n: number): string {
  return new Intl.NumberFormat('en-US').format(Math.round(n || 0));
}

export function formatRelative(ts: number): string {
  const diff = Date.now() - ts;
  const min = Math.floor(diff / 60000);
  if (min < 1) return 'just now';
  if (min < 60) return `${min}m ago`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h ago`;
  const days = Math.floor(hr / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export function formatDate(ts: number | string): string {
  const d = typeof ts === 'string' ? new Date(`${ts}T00:00:00`) : new Date(ts);
  if (Number.isNaN(d.getTime())) return String(ts);
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

export function formatDateTime(ts: number): string {
  return new Date(ts).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function formatTime(ts: number): string {
  return new Date(ts).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
}

export function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  return `${h}h ${m % 60}m`;
}

export function formatClock(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  if (m < 60) return `${m}:${String(rem).padStart(2, '0')}`;
  return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

export function daysBetween(fromKey: string, toKey: string): number {
  const a = new Date(`${fromKey}T00:00:00`).getTime();
  const b = new Date(`${toKey}T00:00:00`).getTime();
  return Math.round((b - a) / 86400000);
}

export function isTodayKey(key: string): boolean {
  return key === todayKey();
}

export function pluralize(n: number, singular: string, plural?: string): string {
  return `${formatNumber(n)} ${n === 1 ? singular : plural ?? `${singular}s`}`;
}

export function stripTrailingPunctuation(text: string): string {
  return text.trim().replace(/[.,;:!?]+$/g, '');
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  return parts
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('');
}
