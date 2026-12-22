import type { PostRecord, SeoAnalysisResult, SeoCheckItem } from '../types/cms';

/**
 * Measures rendered pixel width matching Google SERP typography.
 * Uses Canvas 2D in the browser and an empirical glyph-width estimator on Node.js.
 */
export function measureTextPixels(text: string, font: string): number {
  if (!text) return 0;
  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.font = font;
      return Math.round(ctx.measureText(text).width);
    }
  }
  const isTitle = font.includes('20px');
  const avgGlyph = isTitle ? 9.6 : 7.1;
  let width = 0;
  for (const ch of text) {
    if ('ilIjtfr.,:;!| '.includes(ch)) width += avgGlyph * 0.45;
    else if ('mwMWGOQD@'.includes(ch)) width += avgGlyph * 1.42;
    else if (ch >= 'A' && ch <= 'Z') width += avgGlyph * 1.18;
    else width += avgGlyph;
  }
  return Math.round(width);
}

export function slugify(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/['’"]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 75);
}

export function stripHtmlToWords(html: string): string[] {
  const plain = html
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/\s+/g, ' ')
    .trim();
  if (!plain) return [];
  return plain.split(/\s+/).filter(Boolean);
}

export function countInternalLinks(html: string): number {
  const matches = html.match(/<a\b[^>]*>/gi) || [];
  let count = 0;
  for (const tag of matches) {
    if (/data-post-id=/i.test(tag)) {
      count++;
      continue;
    }
    const hrefMatch = tag.match(/href\s*=\s*["']([^"']+)["']/i);
    if (!hrefMatch) continue;
    const href = hrefMatch[1].trim();
    if (
      href.startsWith('/') ||
      href.startsWith('https://tranzesta.com') ||
      href.startsWith('https://www.tranzesta.com')
    ) {
      count++;
    }
  }
  return count;
}

export function extractHeadingHierarchy(html: string): {
  h1InBodyCount: number;
  skippedLevels: string[];
} {
  const headingMatches = [...html.matchAll(/<h([1-6])\b[^>]*>/gi)];
  let h1InBodyCount = 0;
  const skippedLevels: string[] = [];
  // The page's main H1 is rendered from post.h1_title, so body headings start at H2.
  let previousLevel = 1;

  for (const match of headingMatches) {
    const level = Number(match[1]);
    if (level === 1) {
      h1InBodyCount++;
    }
    if (level > previousLevel + 1) {
      skippedLevels.push(`H${previousLevel} -> H${level}`);
    }
    previousLevel = level;
  }

  return { h1InBodyCount, skippedLevels };
}

export function validateSchemaOverrideJson(raw: string): { valid: boolean; error?: string } {
  if (!raw || !raw.trim()) return { valid: true };
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { valid: false, error: 'Schema override must be a JSON object.' };
    }
    return { valid: true };
  } catch (err) {
    return {
      valid: false,
      error: err instanceof Error ? err.message : 'Invalid JSON syntax.',
    };
  }
}

export function analyzePostSeo(
  post: Partial<PostRecord>,
  existingSlugs: Array<{ id: string; slug: string }>
): SeoAnalysisResult {
  const checks: SeoCheckItem[] = [];

  const h1 = (post.h1_title ?? '').trim();
  const seoTitle = (post.seo_title ?? '').trim();
  const metaDesc = (post.meta_description ?? '').trim();
  const slug = (post.slug ?? '').trim();
  const keyword = (post.primary_keyword ?? '').trim().toLowerCase();
  const html = post.content_html ?? '';
  const words = stripHtmlToWords(html);
  const wordCount = words.length;
  const internalLinkCount = countInternalLinks(html);

  const seoTitleChars = seoTitle.length;
  const seoTitlePixels = measureTextPixels(seoTitle, '20px Arial, sans-serif');
  const metaDescChars = metaDesc.length;
  const metaDescPixels = measureTextPixels(metaDesc, '14px Arial, sans-serif');

  // 1. H1 & SEO Title required blockers
  if (!h1) {
    checks.push({
      id: 'h1-required',
      label: 'H1 title is required',
      status: 'block',
      detail: 'Add a clear H1 heading before publishing.',
    });
  } else {
    checks.push({
      id: 'h1-required',
      label: 'H1 title present',
      status: 'pass',
      detail: `${h1.length} characters`,
    });
  }

  if (!seoTitle) {
    checks.push({
      id: 'seo-title-required',
      label: 'SEO title is required',
      status: 'block',
      detail: 'Target 30–60 characters (max 580px).',
    });
  } else if (seoTitleChars < 30 || seoTitleChars > 60 || seoTitlePixels > 580) {
    checks.push({
      id: 'seo-title-length',
      label: 'SEO title length / width',
      status: 'warn',
      detail: `${seoTitleChars} chars (${seoTitlePixels}px). Recommended: 30–60 chars and <= 580px.`,
    });
  } else {
    checks.push({
      id: 'seo-title-length',
      label: 'SEO title length & width optimal',
      status: 'pass',
      detail: `${seoTitleChars} chars · ${seoTitlePixels}px / 580px`,
    });
  }

  // 2. Meta description
  if (!metaDesc) {
    checks.push({
      id: 'meta-desc-length',
      label: 'Meta description missing',
      status: 'warn',
      detail: 'Recommended: 120–160 chars (max 920px).',
    });
  } else if (metaDescChars < 120 || metaDescChars > 160 || metaDescPixels > 920) {
    checks.push({
      id: 'meta-desc-length',
      label: 'Meta description length / width',
      status: 'warn',
      detail: `${metaDescChars} chars (${metaDescPixels}px). Recommended: 120–160 chars and <= 920px.`,
    });
  } else {
    checks.push({
      id: 'meta-desc-length',
      label: 'Meta description optimal',
      status: 'pass',
      detail: `${metaDescChars} chars · ${metaDescPixels}px / 920px`,
    });
  }

  // 3. Slug format & duplicate check
  const duplicateSlug = existingSlugs.some(
    (other) => other.slug === slug && other.id !== post.id
  );
  if (!slug) {
    checks.push({
      id: 'slug-valid',
      label: 'Slug is required',
      status: 'block',
      detail: 'Provide a lowercase hyphenated URL slug.',
    });
  } else if (duplicateSlug) {
    checks.push({
      id: 'slug-unique',
      label: 'Duplicate slug detected',
      status: 'block',
      detail: `"/blog/${slug}" already belongs to another post.`,
    });
  } else if (!/^[a-z0-9-]+$/.test(slug) || slug.length > 75) {
    checks.push({
      id: 'slug-format',
      label: 'Slug formatting issue',
      status: 'warn',
      detail: 'Use lowercase letters, numbers, and hyphens only (max 75 chars).',
    });
  } else {
    checks.push({
      id: 'slug-valid',
      label: 'Slug format & uniqueness verified',
      status: 'pass',
      detail: `/blog/${slug} (${slug.length}/75 chars)`,
    });
  }

  // 4. Heading hierarchy (one H1 + no skipped levels)
  const { h1InBodyCount, skippedLevels } = extractHeadingHierarchy(html);
  if (h1InBodyCount > 0) {
    checks.push({
      id: 'single-h1',
      label: 'Multiple H1 tags detected',
      status: 'warn',
      detail: `Found ${h1InBodyCount} H1 tag(s) inside body HTML. Use H2/H3 in body since the post title is the single H1.`,
    });
  } else {
    checks.push({
      id: 'single-h1',
      label: 'Single H1 enforced',
      status: 'pass',
      detail: 'Only the post title uses H1.',
    });
  }

  if (skippedLevels.length > 0) {
    checks.push({
      id: 'heading-hierarchy',
      label: 'Skipped heading levels',
      status: 'warn',
      detail: `Detected ${skippedLevels.join(', ')}. Keep sequential H2 -> H3 hierarchy.`,
    });
  } else {
    checks.push({
      id: 'heading-hierarchy',
      label: 'Heading hierarchy clean',
      status: 'pass',
      detail: 'No skipped heading levels.',
    });
  }

  // 5. Primary keyword checks
  let keywordDensityPct = 0;
  let keywordInFirst100 = false;
  if (keyword) {
    const escaped = keyword.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(`\\b${escaped}\\b`, 'gi');
    const fullText = words.join(' ').toLowerCase();
    const first100Text = words.slice(0, 100).join(' ').toLowerCase();
    const kwWordLen = keyword.split(/\s+/).length;
    const matches = fullText.match(regex) || [];
    keywordDensityPct =
      wordCount > 0 ? Number((((matches.length * kwWordLen) / wordCount) * 100).toFixed(2)) : 0;
    keywordInFirst100 = regex.test(first100Text);

    const inTitle = seoTitle.toLowerCase().includes(keyword);
    const inH1 = h1.toLowerCase().includes(keyword);
    const inSlug = slug.includes(slugify(keyword));

    if (!inTitle || !inH1 || !inSlug || !keywordInFirst100) {
      const missing: string[] = [];
      if (!inTitle) missing.push('SEO title');
      if (!inH1) missing.push('H1');
      if (!inSlug) missing.push('slug');
      if (!keywordInFirst100) missing.push('first 100 words');
      checks.push({
        id: 'keyword-placement',
        label: 'Primary keyword placement incomplete',
        status: 'warn',
        detail: `Missing "${post.primary_keyword}" in: ${missing.join(', ')}.`,
      });
    } else {
      checks.push({
        id: 'keyword-placement',
        label: 'Primary keyword placed in all key zones',
        status: 'pass',
        detail: 'Present in SEO title, H1, slug, and first 100 words.',
      });
    }

    if (keywordDensityPct < 0.5 || keywordDensityPct > 2.5) {
      checks.push({
        id: 'keyword-density',
        label: 'Keyword density out of target range',
        status: 'warn',
        detail: `${keywordDensityPct}% (target 0.5% – 2.5%).`,
      });
    } else {
      checks.push({
        id: 'keyword-density',
        label: 'Keyword density on target',
        status: 'pass',
        detail: `${keywordDensityPct}% (target 0.5% – 2.5%).`,
      });
    }
  } else {
    checks.push({
      id: 'keyword-placement',
      label: 'Primary keyword not set',
      status: 'warn',
      detail: 'Add a primary keyword to score placement and density.',
    });
  }

  // 6. Word count & internal links
  if (wordCount < 300) {
    checks.push({
      id: 'word-count',
      label: 'Content below 300 words',
      status: 'warn',
      detail: `${wordCount} words. Aim for at least 300 words for depth.`,
    });
  } else {
    checks.push({
      id: 'word-count',
      label: 'Word count sufficient',
      status: 'pass',
      detail: `${wordCount} words`,
    });
  }

  if (internalLinkCount < 2) {
    checks.push({
      id: 'internal-links',
      label: 'Fewer than 2 internal links',
      status: 'warn',
      detail: `${internalLinkCount} internal link(s). Add at least 2 links to Tranzesta guides.`,
    });
  } else {
    checks.push({
      id: 'internal-links',
      label: 'Internal linking healthy',
      status: 'pass',
      detail: `${internalLinkCount} internal links found.`,
    });
  }

  // 7. Featured image rules
  const hasImg = Boolean((post.featured_image_url ?? '').trim());
  const alt = (post.featured_image_alt ?? '').trim();
  const caption = (post.featured_image_caption ?? '').trim();

  if (hasImg && !alt) {
    checks.push({
      id: 'featured-alt-required',
      label: 'Featured image alt text missing',
      status: 'block',
      detail: 'Alt text is mandatory whenever a featured image is attached.',
    });
  } else if (hasImg) {
    const normalizedAlt = alt.toLowerCase();
    const normalizedCaption = caption.toLowerCase();
    const normalizedTitle = h1.toLowerCase();
    const normalizedSeo = seoTitle.toLowerCase();
    if (
      alt.length < 10 ||
      (caption && normalizedAlt === normalizedCaption) ||
      normalizedAlt === normalizedTitle ||
      normalizedAlt === normalizedSeo ||
      (caption && (normalizedCaption === normalizedTitle || normalizedCaption === normalizedSeo))
    ) {
      checks.push({
        id: 'featured-alt-quality',
        label: 'Alt text & caption must be distinct and specific',
        status: 'warn',
        detail: 'Make alt text and caption descriptive, distinct from each other, and different from the title.',
      });
    } else {
      checks.push({
        id: 'featured-alt-quality',
        label: 'Featured image alt & caption verified',
        status: 'pass',
        detail: 'Specific and distinct from post titles.',
      });
    }

    const width = post.featured_image_width ?? 0;
    const sizeBytes = post.featured_image_size_bytes ?? 0;
    const format = (post.featured_image_format ?? '').toLowerCase();
    if ((width > 0 && width < 1200) || (sizeBytes > 204800) || (format && format !== 'webp')) {
      checks.push({
        id: 'featured-img-specs',
        label: 'Featured image technical specs warning',
        status: 'warn',
        detail: `Width: ${width || '?'}px (>=1200px), Format: ${format || 'unknown'} (WebP), Size: ${sizeBytes ? Math.round(sizeBytes / 1024) + 'KB' : '?'} (<=200KB).`,
      });
    } else {
      checks.push({
        id: 'featured-img-specs',
        label: 'Featured image WebP & size optimal',
        status: 'pass',
        detail: `${width || 1200}px wide · WebP · ${sizeBytes ? Math.round(sizeBytes / 1024) + 'KB' : 'compressed'}`,
      });
    }
  }

  // 8. Schema override JSON validity
  const schemaCheck = validateSchemaOverrideJson(post.schema_override_json ?? '');
  if (!schemaCheck.valid) {
    checks.push({
      id: 'schema-json',
      label: 'Invalid Schema JSON-LD override',
      status: 'block',
      detail: schemaCheck.error ?? 'Must be valid JSON object.',
    });
  } else {
    checks.push({
      id: 'schema-json',
      label: 'Structured data JSON-LD valid',
      status: 'pass',
      detail: `${post.schema_type ?? 'BlogPosting'} + BreadcrumbList + WebSite + Organization`,
    });
  }

  const blockers = checks.filter((c) => c.status === 'block');
  const warnings = checks.filter((c) => c.status === 'warn');
  const passes = checks.filter((c) => c.status === 'pass');

  const total = checks.length || 1;
  const rawScore = ((passes.length + warnings.length * 0.45) / total) * 100;
  const score = blockers.length > 0 ? Math.min(60, Math.round(rawScore)) : Math.round(rawScore);

  return {
    score,
    wordCount,
    internalLinkCount,
    seoTitleChars,
    seoTitlePixels,
    metaDescChars,
    metaDescPixels,
    keywordDensityPct,
    keywordInFirst100,
    blockers,
    warnings,
    passes,
    canPublish: blockers.length === 0,
  };
}

export function buildJsonLdGraph(post: Partial<PostRecord>, siteUrl = 'https://tranzesta.com') {
  const cleanUrl = `${siteUrl}/blog/${post.slug || 'draft-post'}`;
  const canonical = (post.canonical_url ?? '').trim() || cleanUrl;

  const graph: Array<Record<string, unknown>> = [
    {
      '@type': 'Organization',
      '@id': `${siteUrl}/#organization`,
      name: 'Tranzesta',
      url: siteUrl,
      areaServed: ['US', 'UK', 'UAE'],
    },
    {
      '@type': 'WebSite',
      '@id': `${siteUrl}/#website`,
      url: siteUrl,
      name: 'Tranzesta',
      publisher: { '@id': `${siteUrl}/#organization` },
    },
    {
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Home', item: siteUrl },
        { '@type': 'ListItem', position: 2, name: 'Blog', item: `${siteUrl}/blog` },
        { '@type': 'ListItem', position: 3, name: post.h1_title || 'Article', item: canonical },
      ],
    },
    {
      '@type': post.schema_type === 'Article' ? 'Article' : 'BlogPosting',
      headline: post.h1_title || post.seo_title || '',
      description: post.meta_description || post.excerpt || '',
      mainEntityOfPage: canonical,
      datePublished: post.published_at || post.created_at || new Date().toISOString(),
      dateModified: post.updated_at || new Date().toISOString(),
      author: {
        '@type': 'Organization',
        name: 'Tranzesta Tax & Accounting Editorial',
      },
      publisher: { '@id': `${siteUrl}/#organization` },
      ...(post.featured_image_url
        ? {
            image: {
              '@type': 'ImageObject',
              url: post.featured_image_url.startsWith('http')
                ? post.featured_image_url
                : `${siteUrl}${post.featured_image_url}`,
              caption: post.featured_image_caption || post.featured_image_alt || '',
            },
          }
        : {}),
    },
  ];

  if (post.faq_items && post.faq_items.length > 0) {
    const validFaq = post.faq_items.filter((f) => f.question.trim() && f.answer.trim());
    if (validFaq.length > 0) {
      graph.push({
        '@type': 'FAQPage',
        mainEntity: validFaq.map((f) => ({
          '@type': 'Question',
          name: f.question.trim(),
          acceptedAnswer: {
            '@type': 'Answer',
            text: f.answer.trim(),
          },
        })),
      });
    }
  }

  if (post.schema_override_json && post.schema_override_json.trim()) {
    try {
      const override = JSON.parse(post.schema_override_json);
      graph.push(override);
    } catch {
      // Ignored until valid
    }
  }

  return {
    '@context': 'https://schema.org',
    '@graph': graph,
  };
}
