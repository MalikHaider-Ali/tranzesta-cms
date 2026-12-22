import crypto from 'node:crypto';
import sanitizeHtml from 'sanitize-html';
import sharp from 'sharp';
import { verifyImageMagicBytes } from '@/lib/security';
import { slugify } from '@/lib/seo';

export function timingSafeEqualStr(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function sanitizeCmsHtml(html: string, preserveRawHtml = false): string {
  const baseTags = [
    'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
    'p', 'br', 'hr', 'blockquote', 'pre', 'code',
    'ul', 'ol', 'li', 'strong', 'b', 'em', 'i', 'u', 's', 'del', 'sub', 'sup',
    'a', 'img', 'figure', 'figcaption',
    'table', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td', 'caption', 'colgroup', 'col',
    'div', 'span', 'section', 'details', 'summary',
  ];

  return sanitizeHtml(html, {
    allowedTags: baseTags,
    allowedAttributes: {
      a: ['href', 'name', 'target', 'rel', 'data-post-id', 'title', 'class'],
      img: ['src', 'alt', 'title', 'width', 'height', 'loading', 'class'],
      th: ['colspan', 'rowspan', 'align', 'scope', 'class'],
      td: ['colspan', 'rowspan', 'align', 'class'],
      p: ['style', 'class'],
      h1: ['style', 'class', 'id'],
      h2: ['style', 'class', 'id'],
      h3: ['style', 'class', 'id'],
      h4: ['style', 'class', 'id'],
      div: preserveRawHtml ? ['class', 'id', 'data-*'] : ['class'],
      section: preserveRawHtml ? ['class', 'id', 'data-*'] : ['class'],
      table: preserveRawHtml ? ['class', 'id', 'data-*'] : ['class'],
      span: ['class'],
      figure: ['class'],
      figcaption: ['class'],
      details: ['open', 'class'],
    },
    allowedStyles: {
      p: { 'text-align': [/^(left|right|center|justify)$/] },
      h2: { 'text-align': [/^(left|right|center|justify)$/] },
      h3: { 'text-align': [/^(left|right|center|justify)$/] },
    },
    allowedSchemes: ['http', 'https', 'mailto'],
    allowedSchemesByTag: {
      img: ['http', 'https'],
    },
    allowProtocolRelative: false,
    transformTags: {
      a: (tagName, attribs) => {
        const href = (attribs.href || '').trim();
        const isExternal = /^https?:\/\//i.test(href) && !href.includes('tranzesta.com');
        const nextAttribs = { ...attribs };
        if (isExternal && nextAttribs.target === '_blank') {
          const relParts = new Set((nextAttribs.rel || '').split(/\s+/).filter(Boolean));
          relParts.add('noopener');
          relParts.add('noreferrer');
          nextAttribs.rel = Array.from(relParts).join(' ');
        }
        return { tagName, attribs: nextAttribs };
      },
    },
  });
}

export async function optimizeImageToWebp(buffer: Buffer, originalFilename: string) {
  if (!verifyImageMagicBytes(buffer)) {
    throw new Error('Unsupported image signature. Upload JPEG, PNG, or WebP.');
  }
  const metadata = await sharp(buffer).metadata();
  const originalWidth = metadata.width || 0;
  const originalHeight = metadata.height || 0;
  if (originalWidth < 100 || originalHeight < 100) {
    throw new Error('Image dimensions are too small.');
  }

  let pipeline = sharp(buffer).rotate();
  if (originalWidth > 1920) {
    pipeline = pipeline.resize({ width: 1920, withoutEnlargement: true });
  }

  let webpBuf = await pipeline.clone().webp({ quality: 82 }).toBuffer();
  if (webpBuf.length > 200 * 1024) {
    webpBuf = await pipeline.clone().webp({ quality: 70 }).toBuffer();
  }
  if (webpBuf.length > 200 * 1024) {
    webpBuf = await pipeline.clone().webp({ quality: 56 }).toBuffer();
  }

  const outMeta = await sharp(webpBuf).metadata();
  const suffix = crypto.randomBytes(4).toString('hex');
  const cleanBase = slugify(originalFilename.replace(/\.[^.]+$/, '')) || 'image';
  const filename = `${cleanBase}-${suffix}.webp`;

  return {
    buffer: webpBuf,
    filename,
    width: outMeta.width || originalWidth,
    height: outMeta.height || originalHeight,
    size_bytes: webpBuf.length,
    format: 'webp',
  };
}
