import type { FaqItem } from '../types/cms';

const FAQ_HEADING_PATTERNS = [
  /^frequently\s+asked\s+questions?$/i,
  /^faqs?$/i,
];

function stripTags(html: string): string {
  return html
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function escapeHtmlText(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function isFaqHeadingText(rawText: string): boolean {
  const cleaned = rawText
    .replace(/[:?.\-–—]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return FAQ_HEADING_PATTERNS.some((re) => re.test(cleaned));
}

export interface ExtractedFaqResult {
  bodyHtml: string;
  faqHeading: string;
  faqItems: FaqItem[];
  hasDetectedFaq: boolean;
}

/**
 * Detects an FAQ section starting with an H2 ("Frequently Asked Questions" or "FAQs"),
 * followed by H3 question headings and their following answer paragraphs.
 * Strips that FAQ slice from bodyHtml so it is never duplicated.
 */
export function extractFaqSectionFromHtml(html: string): ExtractedFaqResult {
  const defaultResult: ExtractedFaqResult = {
    bodyHtml: html,
    faqHeading: 'Frequently Asked Questions',
    faqItems: [],
    hasDetectedFaq: false,
  };
  if (!html || !html.trim()) return defaultResult;

  const h2Regex = /<h2\b[^>]*>([\s\S]*?)<\/h2>/gi;
  const h2Matches = [...html.matchAll(h2Regex)];

  const faqH2Index = h2Matches.findIndex((m) => isFaqHeadingText(stripTags(m[1] || '')));
  if (faqH2Index === -1) return defaultResult;

  const faqH2Match = h2Matches[faqH2Index];
  const faqStart = faqH2Match.index ?? 0;
  const faqH2End = faqStart + faqH2Match[0].length;
  const nextH2Match = h2Matches[faqH2Index + 1];
  const faqSectionEnd = nextH2Match?.index ?? html.length;

  const faqHeading = stripTags(faqH2Match[1] || '') || 'Frequently Asked Questions';
  const beforeFaq = html.slice(0, faqStart).trim();
  const faqSlice = html.slice(faqH2End, faqSectionEnd);
  const afterFaq = html.slice(faqSectionEnd).trim();

  // Extract each H3 question and all following paragraphs / list items until the next H3
  const h3Regex = /<h3\b[^>]*>([\s\S]*?)<\/h3>/gi;
  const h3Matches = [...faqSlice.matchAll(h3Regex)];
  const faqItems: FaqItem[] = [];

  for (let i = 0; i < h3Matches.length; i++) {
    const current = h3Matches[i];
    const qStart = (current.index ?? 0) + current[0].length;
    const qEnd = h3Matches[i + 1]?.index ?? faqSlice.length;
    const question = stripTags(current[1] || '');
    const answerBlock = faqSlice.slice(qStart, qEnd);

    // Collect every paragraph (and list items if present) in order
    const paragraphs: string[] = [];
    const blockMatches = [
      ...answerBlock.matchAll(/<(p|li)\b[^>]*>([\s\S]*?)<\/\1>/gi),
    ];
    for (const bm of blockMatches) {
      const text = stripTags(bm[2] || '');
      if (text) paragraphs.push(text);
    }

    // Fallback if loose text without <p> tags exists
    if (paragraphs.length === 0) {
      const fallback = stripTags(answerBlock);
      if (fallback) paragraphs.push(fallback);
    }

    if (question) {
      faqItems.push({
        question,
        answer: paragraphs.join('\n\n'),
      });
    }
  }

  const bodyHtml = [beforeFaq, afterFaq].filter(Boolean).join('\n').trim();

  return {
    bodyHtml,
    faqHeading,
    faqItems,
    hasDetectedFaq: true,
  };
}

/**
 * Serializes FAQ pairs back into canonical H2 / H3 / <p> HTML
 * so build/build-blog.js generates FAQPage JSON-LD reliably and keeps every answer paragraph.
 */
export function serializeFaqSectionHtml(
  faqHeading: string,
  faqItems: FaqItem[]
): string {
  const valid = faqItems
    .map((item) => ({
      question: item.question.trim(),
      paragraphs: item.answer
        .split(/\n{2,}|\r?\n/)
        .map((p) => p.trim())
        .filter(Boolean),
    }))
    .filter((item) => item.question.length > 0 && item.paragraphs.length > 0);

  if (valid.length === 0) return '';

  const heading = faqHeading.trim() || 'Frequently Asked Questions';
  const blocks = valid.map(
    (item) =>
      `<h3>${escapeHtmlText(item.question)}</h3>\n${item.paragraphs
        .map((p) => `<p class="rv in">${escapeHtmlText(p)}</p>`)
        .join('\n')}`
  );

  return `<h2 class="rv in">${escapeHtmlText(heading)}</h2>\n${blocks.join('\n')}`;
}

/**
 * Strips any duplicate FAQ H2 section from bodyHtml and appends the serialized FAQ section once.
 * If faqItems is empty and bodyHtml had no FAQ section, returns bodyHtml untouched (safe for old posts).
 */
export function mergeBodyAndFaqHtml(
  bodyHtml: string,
  faqHeading: string,
  faqItems: FaqItem[]
): string {
  const stripped = extractFaqSectionFromHtml(bodyHtml).bodyHtml;
  const faqHtml = serializeFaqSectionHtml(faqHeading, faqItems);
  if (!faqHtml) return stripped || bodyHtml;
  return [stripped, faqHtml].filter(Boolean).join('\n');
}
