'use client';

import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { useEditor, EditorContent } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Underline from '@tiptap/extension-underline';
import TextAlign from '@tiptap/extension-text-align';
import LinkExtension from '@tiptap/extension-link';
import ImageExtension from '@tiptap/extension-image';
import { Table } from '@tiptap/extension-table';
import { TableRow } from '@tiptap/extension-table-row';
import { TableCell } from '@tiptap/extension-table-cell';
import { TableHeader } from '@tiptap/extension-table-header';
import {
  ArrowLeft,
  Bold,
  Italic,
  Underline as UnderlineIcon,
  Strikethrough,
  RemoveFormatting,
  List,
  ListOrdered,
  AlignLeft,
  AlignCenter,
  AlignRight,
  AlignJustify,
  Link2,
  Image as ImageIcon,
  Table as TableIcon,
  Undo2,
  Redo2,
  FileUp,
  Eye,
  Code2,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Trash2,
  Plus,
  X,
  ArrowUp,
  ArrowDown,
  HelpCircle,
} from 'lucide-react';
import { apiRequest } from '@/lib/api';
import { analyzePostSeo, buildJsonLdGraph, slugify } from '@/lib/seo';
import {
  extractFaqSectionFromHtml,
  mergeBodyAndFaqHtml,
} from '@/lib/faq';
import type {
  FaqItem,
  PictureAsset,
  PostRecord,
  PostStatus,
  RobotsDirective,
  SchemaType,
  SearchIntent,
  UserRecord,
} from '@/types/cms';

interface PostEditorProps {
  user: UserRecord;
  initialPost: PostRecord | null;
  allPosts: PostRecord[];
  onBack: () => void;
  onSaved: () => Promise<void>;
}

const AVAILABLE_CATEGORIES = [
  'US Tax',
  'UK Tax',
  'UAE Corporate Tax',
  'Cross-Border Accounting',
  'Transfer Pricing',
  'Expat Compliance',
];

function cleanWordAndGoogleDocsHtml(rawHtml: string): string {
  const parser = new DOMParser();
  const doc = parser.parseFromString(rawHtml, 'text/html');

  // Convert H1 inside pasted Word/Docs fragments into H2 to preserve single-H1 rule
  doc.querySelectorAll('h1').forEach((h1) => {
    const h2 = doc.createElement('h2');
    h2.innerHTML = h1.innerHTML;
    h1.replaceWith(h2);
  });

  // Remove junk Google Docs / MS Word attributes & empty spans
  const allowedTags = new Set([
    'H2', 'H3', 'H4', 'P', 'BR', 'STRONG', 'B', 'EM', 'I', 'U', 'S', 'DEL',
    'UL', 'OL', 'LI', 'A', 'BLOCKQUOTE', 'TABLE', 'THEAD', 'TBODY', 'TR', 'TH', 'TD',
  ]);

  const walk = (node: Element) => {
    for (const child of Array.from(node.children)) {
      walk(child);
      if (child.tagName === 'SPAN' || child.tagName === 'FONT' || child.tagName === 'O:P') {
        const frag = doc.createDocumentFragment();
        while (child.firstChild) frag.appendChild(child.firstChild);
        child.replaceWith(frag);
        continue;
      }
      if (!allowedTags.has(child.tagName)) {
        if (child.tagName === 'DIV') {
          const p = doc.createElement('p');
          p.innerHTML = child.innerHTML;
          child.replaceWith(p);
        }
        continue;
      }
      // Strip inline styles and mso classes
      child.removeAttribute('style');
      child.removeAttribute('class');
      child.removeAttribute('id');
      if (child.tagName === 'A') {
        const href = child.getAttribute('href') || '';
        if (!/^https?:\/\/|^\/|^mailto:/i.test(href)) {
          child.removeAttribute('href');
        }
      }
    }
  };
  walk(doc.body);
  return doc.body.innerHTML;
}

function plainTextToStructuredHtml(text: string): string {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const out: string[] = [];
  let inUl = false;
  let inOl = false;

  const closeLists = () => {
    if (inUl) {
      out.push('</ul>');
      inUl = false;
    }
    if (inOl) {
      out.push('</ol>');
      inOl = false;
    }
  };

  const esc = (s: string) =>
    s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      closeLists();
      continue;
    }
    if (line.startsWith('### ')) {
      closeLists();
      out.push(`<h3>${esc(line.slice(4))}</h3>`);
    } else if (line.startsWith('## ') || line.startsWith('# ')) {
      closeLists();
      out.push(`<h2>${esc(line.replace(/^#{1,2}\s+/, ''))}</h2>`);
    } else if (/^[-*•]\s+/.test(line)) {
      if (inOl) {
        out.push('</ol>');
        inOl = false;
      }
      if (!inUl) {
        out.push('<ul>');
        inUl = true;
      }
      out.push(`<li>${esc(line.replace(/^[-*•]\s+/, ''))}</li>`);
    } else if (/^\d+[.)]\s+/.test(line)) {
      if (inUl) {
        out.push('</ul>');
        inUl = false;
      }
      if (!inOl) {
        out.push('<ol>');
        inOl = true;
      }
      out.push(`<li>${esc(line.replace(/^\d+[.)]\s+/, ''))}</li>`);
    } else {
      closeLists();
      out.push(`<p>${esc(line)}</p>`);
    }
  }
  closeLists();
  return out.join('');
}

function sanitizePreviewHtml(rawHtml: string): string {
  if (typeof window === 'undefined' || !rawHtml) return rawHtml;
  const parser = new DOMParser();
  const doc = parser.parseFromString(rawHtml, 'text/html');
  doc.querySelectorAll('script, style, iframe, object, embed').forEach((el) => el.remove());
  doc.querySelectorAll('*').forEach((el) => {
    for (const attr of Array.from(el.attributes)) {
      if (/^on/i.test(attr.name)) {
        el.removeAttribute(attr.name);
      } else if (
        (attr.name === 'href' || attr.name === 'src') &&
        /^\s*(javascript|data|vbscript):/i.test(attr.value)
      ) {
        el.removeAttribute(attr.name);
      }
    }
  });
  return doc.body.innerHTML;
}

export function PostEditor({
  user,
  initialPost,
  allPosts,
  onBack,
  onSaved,
}: PostEditorProps) {
  const isNew = !initialPost;
  const canPublish = user.role === 'Admin' || user.role === 'Editor';

  const [h1Title, setH1Title] = useState(initialPost?.h1_title || '');
  const [seoTitle, setSeoTitle] = useState(initialPost?.seo_title || '');
  const [metaDescription, setMetaDescription] = useState(initialPost?.meta_description || '');
  const [excerpt, setExcerpt] = useState(initialPost?.excerpt || '');
  const [slug, setSlug] = useState(initialPost?.slug || '');
  const [slugTouched, setSlugTouched] = useState(Boolean(initialPost?.slug));
  const [canonicalUrl, setCanonicalUrl] = useState(initialPost?.canonical_url || '');
  const [primaryKeyword, setPrimaryKeyword] = useState(initialPost?.primary_keyword || '');
  const [secondaryKeywordsText, setSecondaryKeywordsText] = useState(
    (initialPost?.secondary_keywords || []).join(', ')
  );
  const [searchIntent, setSearchIntent] = useState<SearchIntent>(
    initialPost?.search_intent || 'Informational'
  );
  const [categories, setCategories] = useState<string[]>(
    initialPost?.categories || ['Cross-Border Accounting']
  );
  const [robots, setRobots] = useState<RobotsDirective>(initialPost?.robots || 'index, follow');
  const [schemaType, setSchemaType] = useState<SchemaType>(initialPost?.schema_type || 'BlogPosting');
  const [schemaOverrideJson, setSchemaOverrideJson] = useState(
    initialPost?.schema_override_json || ''
  );
  const initialExtracted = useMemo(
    () => extractFaqSectionFromHtml(initialPost?.content_html || '<p></p>'),
    [initialPost]
  );

  const [faqHeading, setFaqHeading] = useState<string>(
    initialPost?.faq_heading || initialExtracted.faqHeading
  );
  const [faqItems, setFaqItems] = useState<FaqItem[]>(() =>
    initialExtracted.hasDetectedFaq
      ? initialExtracted.faqItems
      : initialPost?.faq_items || []
  );
  const [faqNotice, setFaqNotice] = useState<string | null>(
    initialExtracted.hasDetectedFaq
      ? `Detected "${initialExtracted.faqHeading}" section (${initialExtracted.faqItems.length} Q&A pair(s)) and moved it to the FAQ panel below.`
      : null
  );

  const [featuredImageId, setFeaturedImageId] = useState<string | null>(
    initialPost?.featured_image_id || null
  );
  const [featuredImageUrl, setFeaturedImageUrl] = useState(initialPost?.featured_image_url || '');
  const [featuredImageAlt, setFeaturedImageAlt] = useState(initialPost?.featured_image_alt || '');
  const [featuredImageCaption, setFeaturedImageCaption] = useState(
    initialPost?.featured_image_caption || ''
  );
  const [featuredMeta, setFeaturedMeta] = useState<{
    width?: number;
    size_bytes?: number;
    format?: string;
  }>({
    width: initialPost?.featured_image_width,
    size_bytes: initialPost?.featured_image_size_bytes,
    format: initialPost?.featured_image_format,
  });

  const [preserveRawHtml, setPreserveRawHtml] = useState(
    Boolean(initialPost?.preserve_raw_html)
  );
  const [contentHtml, setContentHtml] = useState(initialExtracted.bodyHtml || '<p></p>');
  const [scheduledAt, setScheduledAt] = useState(initialPost?.scheduled_at || '');

  // Modals & UI panels
  const [pictures, setPictures] = useState<PictureAsset[]>([]);
  const [picturePickerMode, setPicturePickerMode] = useState<'featured' | 'inline' | null>(null);
  const [linkModalOpen, setLinkModalOpen] = useState(false);
  const [linkTab, setLinkTab] = useState<'internal' | 'external'>('internal');
  const [internalSearch, setInternalSearch] = useState('');
  const [externalUrl, setExternalUrl] = useState('https://');
  const [externalNewTab, setExternalNewTab] = useState(true);
  const [externalNofollow, setExternalNofollow] = useState(false);
  const [externalSponsored, setExternalSponsored] = useState(false);

  const [previewOpen, setPreviewOpen] = useState(false);
  const [schemaPanelOpen, setSchemaPanelOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const docxInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    apiRequest<{ pictures: PictureAsset[] }>('/api/pictures')
      .then((res) => setPictures(res.pictures))
      .catch(() => {});
  }, []);

  const CustomLink = useMemo(
    () =>
      LinkExtension.extend({
        addAttributes() {
          return {
            ...this.parent?.(),
            'data-post-id': { default: null },
            rel: { default: null },
            target: { default: null },
          };
        },
      }),
    []
  );

  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        heading: { levels: [2, 3] },
      }),
      Underline,
      TextAlign.configure({ types: ['heading', 'paragraph'] }),
      CustomLink.configure({ openOnClick: false }),
      ImageExtension,
      Table.configure({ resizable: true }),
      TableRow,
      TableHeader,
      TableCell,
    ],
    content: contentHtml,
    editorProps: {
      attributes: {
        class: 'tiptap-editor-content px-5 py-4',
        spellcheck: 'true',
      },
      transformPastedHTML(html) {
        const cleaned = cleanWordAndGoogleDocsHtml(html);
        const extracted = extractFaqSectionFromHtml(cleaned);
        if (extracted.hasDetectedFaq && extracted.faqItems.length > 0) {
          queueMicrotask(() => {
            setFaqHeading(extracted.faqHeading);
            setFaqItems((prev) => {
              const existingQs = new Set(prev.map((q) => q.question.trim().toLowerCase()));
              const additions = extracted.faqItems.filter(
                (item) => !existingQs.has(item.question.trim().toLowerCase())
              );
              return additions.length > 0 ? [...prev, ...additions] : prev;
            });
            setFaqNotice(
              `Detected "${extracted.faqHeading}" in pasted content and moved ${extracted.faqItems.length} Q&A pair(s) to the FAQ panel.`
            );
          });
          return extracted.bodyHtml;
        }
        return cleaned;
      },
      handlePaste(_view, event) {
        const html = event.clipboardData?.getData('text/html');
        const text = event.clipboardData?.getData('text/plain');
        if (!html && text && /\n/.test(text)) {
          event.preventDefault();
          const structured = plainTextToStructuredHtml(text);
          const extracted = extractFaqSectionFromHtml(structured);
          if (extracted.hasDetectedFaq && extracted.faqItems.length > 0) {
            setFaqHeading(extracted.faqHeading);
            setFaqItems((prev) => {
              const existingQs = new Set(prev.map((q) => q.question.trim().toLowerCase()));
              const additions = extracted.faqItems.filter(
                (item) => !existingQs.has(item.question.trim().toLowerCase())
              );
              return additions.length > 0 ? [...prev, ...additions] : prev;
            });
            setFaqNotice(
              `Detected "${extracted.faqHeading}" in pasted text and moved ${extracted.faqItems.length} Q&A pair(s) to the FAQ panel.`
            );
            if (extracted.bodyHtml) {
              editor?.chain().focus().insertContent(extracted.bodyHtml).run();
            }
          } else {
            editor?.chain().focus().insertContent(structured).run();
          }
          return true;
        }
        return false;
      },
    },
    onUpdate({ editor: ed }) {
      if (!preserveRawHtml) {
        setContentHtml(ed.getHTML());
      }
    },
  });

  // Sync H1 -> Slug when creating new post
  useEffect(() => {
    if (!slugTouched && h1Title) {
      const nextSlug = slugify(h1Title);
      setSlug(nextSlug);
      if (!canonicalUrl || canonicalUrl.startsWith('https://tranzesta.com/blog/')) {
        setCanonicalUrl(`https://tranzesta.com/blog/${nextSlug}`);
      }
    }
  }, [h1Title, slugTouched]);

  const mergedContentHtml = useMemo(
    () => mergeBodyAndFaqHtml(contentHtml, faqHeading, faqItems),
    [contentHtml, faqHeading, faqItems]
  );

  const draftCandidate: Partial<PostRecord> = useMemo(
    () => ({
      id: initialPost?.id,
      h1_title: h1Title,
      seo_title: seoTitle,
      meta_description: metaDescription,
      excerpt,
      slug,
      canonical_url: canonicalUrl,
      primary_keyword: primaryKeyword,
      content_html: mergedContentHtml,
      schema_type: schemaType,
      schema_override_json: schemaOverrideJson,
      faq_items: faqItems,
      featured_image_url: featuredImageUrl,
      featured_image_alt: featuredImageAlt,
      featured_image_caption: featuredImageCaption,
      featured_image_width: featuredMeta.width,
      featured_image_size_bytes: featuredMeta.size_bytes,
      featured_image_format: featuredMeta.format,
      published_at: initialPost?.published_at,
      created_at: initialPost?.created_at,
      updated_at: new Date().toISOString(),
    }),
    [
      initialPost,
      h1Title,
      seoTitle,
      metaDescription,
      excerpt,
      slug,
      canonicalUrl,
      primaryKeyword,
      mergedContentHtml,
      schemaType,
      schemaOverrideJson,
      faqItems,
      featuredImageUrl,
      featuredImageAlt,
      featuredImageCaption,
      featuredMeta,
    ]
  );

  const seo = useMemo(
    () =>
      analyzePostSeo(
        draftCandidate,
        allPosts.map((p) => ({ id: p.id, slug: p.slug }))
      ),
    [draftCandidate, allPosts]
  );

  const jsonLdGraph = useMemo(() => buildJsonLdGraph(draftCandidate), [draftCandidate]);

  async function handleSave(targetStatus: PostStatus) {
    setSaving(true);
    setSaveMessage(null);
    try {
      const payload = {
        slug: slugify(slug || h1Title),
        h1_title: h1Title,
        seo_title: seoTitle,
        meta_description: metaDescription,
        excerpt,
        content_html: mergedContentHtml,
        preserve_raw_html: preserveRawHtml,
        canonical_url: canonicalUrl,
        primary_keyword: primaryKeyword,
        secondary_keywords: secondaryKeywordsText
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        search_intent: searchIntent,
        categories,
        robots,
        schema_type: schemaType,
        schema_override_json: schemaOverrideJson,
        faq_heading: faqHeading,
        faq_items: faqItems.filter((f) => f.question.trim() && f.answer.trim()),
        featured_image_id: featuredImageId,
        featured_image_url: featuredImageUrl,
        featured_image_alt: featuredImageAlt,
        featured_image_caption: featuredImageCaption,
        featured_image_width: featuredMeta.width,
        featured_image_size_bytes: featuredMeta.size_bytes,
        featured_image_format: featuredMeta.format,
        status: targetStatus,
        scheduled_at: targetStatus === 'scheduled' ? scheduledAt || new Date().toISOString() : null,
      };

      const res = await apiRequest<{ post: PostRecord; autoRedirect?: { source_path: string; target_path: string } | null }>(
        isNew ? '/api/posts' : `/api/posts/${initialPost!.id}`,
        {
          method: isNew ? 'POST' : 'PUT',
          body: JSON.stringify(payload),
        }
      );

      setSaveMessage({
        type: 'ok',
        text: `Saved as ${res.post.status.replace('_', ' ')}${
          res.autoRedirect
            ? `. Auto-created 301 redirect: ${res.autoRedirect.source_path} -> ${res.autoRedirect.target_path}`
            : '.'
        }`,
      });
      await onSaved();
    } catch (err) {
      setSaveMessage({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to save post.',
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleDeletePost() {
    if (!initialPost) return;
    setSaving(true);
    try {
      await apiRequest(`/api/posts/${initialPost.id}`, { method: 'DELETE' });
      await onSaved();
      onBack();
    } catch (err) {
      setSaveMessage({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to delete post.',
      });
      setSaving(false);
    }
  }

  async function handleDocxUpload(file: File) {
    setSaveMessage(null);
    const fd = new FormData();
    fd.append('file', file);
    try {
      const res = await apiRequest<{
        html: string;
        faqHeading?: string;
        faqItems?: FaqItem[];
        hasDetectedFaq?: boolean;
        extractedImages: Array<{ id: string; url: string; filename: string }>;
      }>('/api/import-docx', {
        method: 'POST',
        body: fd,
      });
      setPreserveRawHtml(false);
      setContentHtml(res.html || '<p></p>');
      editor?.commands.setContent(res.html || '<p></p>');
      if (res.hasDetectedFaq && res.faqItems && res.faqItems.length > 0) {
        setFaqHeading(res.faqHeading || 'Frequently Asked Questions');
        setFaqItems(res.faqItems);
        setFaqNotice(
          `Detected "${res.faqHeading || 'Frequently Asked Questions'}" in .docx import and loaded ${res.faqItems.length} Q&A pair(s) into the FAQ panel.`
        );
      }
      setSaveMessage({
        type: 'ok',
        text:
          res.extractedImages.length > 0
            ? `Imported .docx draft with ${res.extractedImages.length} image(s) converted to WebP. Review image alt text in Pictures.`
            : 'Imported .docx draft cleanly into editor.',
      });
    } catch (err) {
      setSaveMessage({
        type: 'err',
        text: err instanceof Error ? err.message : 'DOCX import failed.',
      });
    }
  }

  function moveFaqItem(index: number, direction: -1 | 1) {
    const target = index + direction;
    if (target < 0 || target >= faqItems.length) return;
    setFaqItems((prev) => {
      const next = [...prev];
      const [moved] = next.splice(index, 1);
      next.splice(target, 0, moved);
      return next;
    });
  }

  function insertInternalLink(post: PostRecord) {
    editor
      ?.chain()
      .focus()
      .extendMarkRange('link')
      .setLink({
        href: `/blog/${post.slug}`,
        'data-post-id': post.id,
        target: null,
        rel: null,
      } as never)
      .run();
    setLinkModalOpen(false);
  }

  function insertExternalLink() {
    const cleanUrl = externalUrl.trim();
    if (!/^https?:\/\//i.test(cleanUrl)) return;
    const relParts = ['noopener', 'noreferrer'];
    if (externalNofollow) relParts.push('nofollow');
    if (externalSponsored) relParts.push('sponsored');
    editor
      ?.chain()
      .focus()
      .extendMarkRange('link')
      .setLink({
        href: cleanUrl,
        target: externalNewTab ? '_blank' : null,
        rel: relParts.join(' '),
      } as never)
      .run();
    setLinkModalOpen(false);
  }

  function toggleCategory(cat: string) {
    setCategories((prev) =>
      prev.includes(cat) ? prev.filter((c) => c !== cat) : [...prev, cat]
    );
  }

  const toolbarBtn = (active: boolean) =>
    `p-1.5 rounded text-xs font-medium transition-colors ${
      active
        ? 'bg-[#8a5a22] text-white'
        : 'text-[#3b332d] hover:bg-[#ebe6e1]'
    }`;

  return (
    <div className="space-y-4">
      {/* Top Action Bar */}
      <div className="bg-white rounded-xl border border-[#e2dfdc] px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[#433b35] hover:text-[#181311]"
          >
            <ArrowLeft className="w-4 h-4" />
            Back to posts
          </button>
          <span className="text-xs text-[#a89f97]">|</span>
          <span className="text-xs font-medium text-[#5c534c]">
            {isNew ? 'New article' : `Editing · ${initialPost?.status.replace('_', ' ')}`}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={docxInputRef}
            type="file"
            accept=".docx"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) handleDocxUpload(f);
              e.target.value = '';
            }}
          />
          <button
            type="button"
            onClick={() => docxInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#f6f4f2] hover:bg-[#ebe6e1] border border-[#dad5d0] rounded-lg"
          >
            <FileUp className="w-3.5 h-3.5 text-[#8a5a22]" />
            Import .docx
          </button>

          <button
            type="button"
            onClick={() => setPreviewOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white hover:bg-[#faf8f6] border border-[#dad5d0] rounded-lg"
          >
            <Eye className="w-3.5 h-3.5" />
            Preview
          </button>

          <button
            type="button"
            disabled={saving}
            onClick={() => handleSave('draft')}
            className="px-3 py-1.5 text-xs font-medium bg-white hover:bg-[#faf8f6] border border-[#dad5d0] rounded-lg"
          >
            Save draft
          </button>

          <button
            type="button"
            disabled={saving}
            onClick={() => handleSave('awaiting_approval')}
            className="px-3 py-1.5 text-xs font-medium bg-amber-100 hover:bg-amber-200 text-amber-950 border border-amber-300 rounded-lg"
          >
            Submit for approval
          </button>

          {canPublish && (
            <button
              type="button"
              disabled={saving || !seo.canPublish}
              title={!seo.canPublish ? 'Resolve publish blockers in SEO sidebar first' : 'Publish post'}
              onClick={() => handleSave('published')}
              className="px-4 py-1.5 text-xs font-medium bg-[#8a5a22] hover:bg-[#73491a] text-white rounded-lg disabled:opacity-50"
            >
              Publish
            </button>
          )}
        </div>
      </div>

      {saveMessage && (
        <div
          className={`rounded-xl px-4 py-2.5 text-xs flex items-center gap-2 border ${
            saveMessage.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-red-50 border-red-200 text-red-800'
          }`}
        >
          {saveMessage.type === 'ok' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <XCircle className="w-4 h-4 shrink-0" />
          )}
          <span>{saveMessage.text}</span>
        </div>
      )}

      {/* Main 2-column Workspace: Editor + Live SEO Sidebar */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* Left: Fields + Editor (8 cols) */}
        <div className="xl:col-span-8 space-y-5">
          {/* Core Meta Fields */}
          <div className="bg-white rounded-xl border border-[#e2dfdc] p-5 space-y-4">
            <div>
              <label className="block text-xs font-medium text-[#3b332d] mb-1">H1 Title</label>
              <input
                type="text"
                value={h1Title}
                onChange={(e) => setH1Title(e.target.value)}
                placeholder="e.g. US-UK Tax Treaty Guide for Cross-Border Founders"
                className="w-full px-3 py-2 text-base font-semibold border border-[#d6d0ca] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#8a5a22]/30"
              />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-medium text-[#3b332d]">SEO Title</label>
                  <span className="text-[11px] font-mono tabular-nums text-[#6d625a]">
                    {seo.seoTitleChars}/60 · {seo.seoTitlePixels}/580px
                  </span>
                </div>
                <input
                  type="text"
                  value={seoTitle}
                  onChange={(e) => setSeoTitle(e.target.value)}
                  placeholder="30–60 characters (<= 580px)"
                  className="w-full px-3 py-1.5 text-sm border border-[#d6d0ca] rounded-lg"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-medium text-[#3b332d]">URL Slug</label>
                  <span className="text-[11px] font-mono tabular-nums text-[#6d625a]">
                    {slug.length}/75
                  </span>
                </div>
                <input
                  type="text"
                  value={slug}
                  onChange={(e) => {
                    setSlugTouched(true);
                    setSlug(slugify(e.target.value));
                  }}
                  placeholder="us-uk-tax-treaty-guide"
                  className="w-full px-3 py-1.5 text-sm font-mono border border-[#d6d0ca] rounded-lg"
                />
                {initialPost?.status === 'published' && slug !== initialPost.slug && (
                  <p className="text-[11px] text-[#8a5a22] mt-1">
                    Changing a published slug will auto-create a permanent 301 redirect.
                  </p>
                )}
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-medium text-[#3b332d]">Meta Description</label>
                <span className="text-[11px] font-mono tabular-nums text-[#6d625a]">
                  {seo.metaDescChars}/160 · {seo.metaDescPixels}/920px
                </span>
              </div>
              <textarea
                rows={2}
                value={metaDescription}
                onChange={(e) => setMetaDescription(e.target.value)}
                placeholder="120–160 characters (<= 920px)"
                className="w-full px-3 py-1.5 text-sm border border-[#d6d0ca] rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#3b332d] mb-1">Excerpt</label>
              <textarea
                rows={2}
                value={excerpt}
                onChange={(e) => setExcerpt(e.target.value)}
                placeholder="Short summary for blog index cards..."
                className="w-full px-3 py-1.5 text-sm border border-[#d6d0ca] rounded-lg"
              />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-medium text-[#3b332d] mb-1">Primary Keyword</label>
                <input
                  type="text"
                  value={primaryKeyword}
                  onChange={(e) => setPrimaryKeyword(e.target.value)}
                  placeholder="e.g. US-UK tax treaty"
                  className="w-full px-3 py-1.5 text-sm border border-[#d6d0ca] rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#3b332d] mb-1">Secondary Keywords</label>
                <input
                  type="text"
                  value={secondaryKeywordsText}
                  onChange={(e) => setSecondaryKeywordsText(e.target.value)}
                  placeholder="comma, separated"
                  className="w-full px-3 py-1.5 text-sm border border-[#d6d0ca] rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#3b332d] mb-1">Search Intent</label>
                <select
                  value={searchIntent}
                  onChange={(e) => setSearchIntent(e.target.value as SearchIntent)}
                  className="w-full px-3 py-1.5 text-sm border border-[#d6d0ca] rounded-lg bg-white"
                >
                  <option value="Informational">Informational</option>
                  <option value="Commercial">Commercial</option>
                  <option value="Transactional">Transactional</option>
                  <option value="Navigational">Navigational</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-medium text-[#3b332d] mb-1">Canonical URL</label>
                <input
                  type="url"
                  value={canonicalUrl}
                  onChange={(e) => setCanonicalUrl(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs font-mono border border-[#d6d0ca] rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#3b332d] mb-1">Robots Directive</label>
                <select
                  value={robots}
                  onChange={(e) => setRobots(e.target.value as RobotsDirective)}
                  className="w-full px-3 py-1.5 text-sm border border-[#d6d0ca] rounded-lg bg-white"
                >
                  <option value="index, follow">index, follow</option>
                  <option value="noindex, follow">noindex, follow (excluded from sitemap)</option>
                  <option value="noindex, nofollow">noindex, nofollow (excluded from sitemap)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#3b332d] mb-1">Schema Type</label>
                <select
                  value={schemaType}
                  onChange={(e) => setSchemaType(e.target.value as SchemaType)}
                  className="w-full px-3 py-1.5 text-sm border border-[#d6d0ca] rounded-lg bg-white"
                >
                  <option value="BlogPosting">BlogPosting</option>
                  <option value="Article">Article</option>
                  <option value="FAQPage">FAQPage</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#3b332d] mb-1.5">Categories</label>
              <div className="flex flex-wrap gap-2">
                {AVAILABLE_CATEGORIES.map((cat) => {
                  const active = categories.includes(cat);
                  return (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => toggleCategory(cat)}
                      className={`px-2.5 py-1 text-xs font-medium rounded-lg border transition-colors ${
                        active
                          ? 'bg-[#8a5a22] text-white border-[#8a5a22]'
                          : 'bg-[#f6f4f2] text-[#3b332d] border-[#dad5d0] hover:bg-[#ebe6e1]'
                      }`}
                    >
                      {cat}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Rich Text / Legacy Raw HTML Editor */}
          <div className="bg-white rounded-xl border border-[#e2dfdc] overflow-hidden">
            <div className="px-4 py-2.5 bg-[#faf8f6] border-b border-[#e5e0db] flex flex-wrap items-center justify-between gap-2">
              {!preserveRawHtml ? (
                <div className="flex flex-wrap items-center gap-1">
                  <button
                    type="button"
                    onClick={() => editor?.chain().focus().setParagraph().run()}
                    className={toolbarBtn(Boolean(editor?.isActive('paragraph')))}
                    title="Paragraph"
                  >
                    P
                  </button>
                  <button
                    type="button"
                    onClick={() => editor?.chain().focus().toggleHeading({ level: 2 }).run()}
                    className={toolbarBtn(Boolean(editor?.isActive('heading', { level: 2 })))}
                    title="Heading 2"
                  >
                    H2
                  </button>
                  <button
                    type="button"
                    onClick={() => editor?.chain().focus().toggleHeading({ level: 3 }).run()}
                    className={toolbarBtn(Boolean(editor?.isActive('heading', { level: 3 })))}
                    title="Heading 3"
                  >
                    H3
                  </button>
                  <span className="mx-1 text-[#d6d0ca]">|</span>
                  <button
                    type="button"
                    onClick={() => editor?.chain().focus().toggleBold().run()}
                    className={toolbarBtn(Boolean(editor?.isActive('bold')))}
                    title="Bold"
                  >
                    <Bold className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => editor?.chain().focus().toggleItalic().run()}
                    className={toolbarBtn(Boolean(editor?.isActive('italic')))}
                    title="Italic"
                  >
                    <Italic className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => editor?.chain().focus().toggleUnderline().run()}
                    className={toolbarBtn(Boolean(editor?.isActive('underline')))}
                    title="Underline"
                  >
                    <UnderlineIcon className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => editor?.chain().focus().toggleStrike().run()}
                    className={toolbarBtn(Boolean(editor?.isActive('strike')))}
                    title="Strikethrough"
                  >
                    <Strikethrough className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => editor?.chain().focus().unsetAllMarks().clearNodes().run()}
                    className={toolbarBtn(false)}
                    title="Clear formatting"
                  >
                    <RemoveFormatting className="w-3.5 h-3.5" />
                  </button>
                  <span className="mx-1 text-[#d6d0ca]">|</span>
                  <button
                    type="button"
                    onClick={() => editor?.chain().focus().toggleBulletList().run()}
                    className={toolbarBtn(Boolean(editor?.isActive('bulletList')))}
                    title="Bullet list"
                  >
                    <List className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => editor?.chain().focus().toggleOrderedList().run()}
                    className={toolbarBtn(Boolean(editor?.isActive('orderedList')))}
                    title="Numbered list"
                  >
                    <ListOrdered className="w-3.5 h-3.5" />
                  </button>
                  <span className="mx-1 text-[#d6d0ca]">|</span>
                  <button
                    type="button"
                    onClick={() => editor?.chain().focus().setTextAlign('left').run()}
                    className={toolbarBtn(Boolean(editor?.isActive({ textAlign: 'left' })))}
                    title="Align left"
                  >
                    <AlignLeft className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => editor?.chain().focus().setTextAlign('center').run()}
                    className={toolbarBtn(Boolean(editor?.isActive({ textAlign: 'center' })))}
                    title="Align center"
                  >
                    <AlignCenter className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => editor?.chain().focus().setTextAlign('right').run()}
                    className={toolbarBtn(Boolean(editor?.isActive({ textAlign: 'right' })))}
                    title="Align right"
                  >
                    <AlignRight className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => editor?.chain().focus().setTextAlign('justify').run()}
                    className={toolbarBtn(Boolean(editor?.isActive({ textAlign: 'justify' })))}
                    title="Justify"
                  >
                    <AlignJustify className="w-3.5 h-3.5" />
                  </button>
                  <span className="mx-1 text-[#d6d0ca]">|</span>
                  <button
                    type="button"
                    onClick={() => setLinkModalOpen(true)}
                    className={toolbarBtn(Boolean(editor?.isActive('link')))}
                    title="Insert internal or external link"
                  >
                    <Link2 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setPicturePickerMode('inline')}
                    className={toolbarBtn(false)}
                    title="Insert image from library"
                  >
                    <ImageIcon className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      editor?.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()
                    }
                    className={toolbarBtn(Boolean(editor?.isActive('table')))}
                    title="Insert table"
                  >
                    <TableIcon className="w-3.5 h-3.5" />
                  </button>
                  <span className="mx-1 text-[#d6d0ca]">|</span>
                  <button
                    type="button"
                    onClick={() => editor?.chain().focus().undo().run()}
                    className={toolbarBtn(false)}
                    title="Undo"
                  >
                    <Undo2 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => editor?.chain().focus().redo().run()}
                    className={toolbarBtn(false)}
                    title="Redo"
                  >
                    <Redo2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ) : (
                <div className="text-xs font-medium text-[#8a5a22]">
                  Legacy / Custom HTML Preservation Mode active — custom classes &amp; data attributes are preserved verbatim.
                </div>
              )}

              <button
                type="button"
                onClick={() => {
                  const next = !preserveRawHtml;
                  setPreserveRawHtml(next);
                  if (!next && editor) {
                    editor.commands.setContent(contentHtml);
                  }
                }}
                className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded border ${
                  preserveRawHtml
                    ? 'bg-[#8a5a22] text-white border-[#8a5a22]'
                    : 'bg-white text-[#433b35] border-[#d6d0ca]'
                }`}
              >
                <Code2 className="w-3.5 h-3.5" />
                {preserveRawHtml ? 'Switch to Visual Editor' : 'Raw / Legacy HTML'}
              </button>
            </div>

            {preserveRawHtml ? (
              <textarea
                rows={18}
                value={contentHtml}
                onChange={(e) => setContentHtml(e.target.value)}
                spellCheck={false}
                className="w-full p-4 font-mono text-xs bg-[#fbfaf9] text-[#181311] focus:outline-none"
              />
            ) : (
              <EditorContent editor={editor} />
            )}
          </div>

          {/* Dedicated FAQ Panel (Question & Multi-Paragraph Answer Pairs) */}
          <div className="bg-white rounded-xl border border-[#e2dfdc] p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <HelpCircle className="w-4 h-4 text-[#8a5a22]" />
                  <h2 className="text-sm font-semibold text-[#181311]">
                    FAQs ({faqItems.length})
                  </h2>
                </div>
                <p className="text-xs text-[#5c534c] mt-0.5">
                  Auto-detected from H2 &ldquo;Frequently Asked Questions&rdquo; / &ldquo;FAQs&rdquo; + H3 questions in posts, pastes, and DOCX imports. Saved once as H2/H3/paragraph HTML for <code className="font-mono">build-blog.js</code> JSON-LD.
                </p>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <select
                  aria-label="FAQ section H2 heading"
                  value={faqHeading}
                  onChange={(e) => setFaqHeading(e.target.value)}
                  className="px-2.5 py-1.5 text-xs border border-[#d6d0ca] rounded-lg bg-white"
                >
                  <option value="Frequently Asked Questions">H2: Frequently Asked Questions</option>
                  <option value="FAQs">H2: FAQs</option>
                </select>
                <button
                  type="button"
                  onClick={() => setFaqItems((prev) => [...prev, { question: '', answer: '' }])}
                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium bg-[#8a5a22] hover:bg-[#73491a] text-white rounded-lg whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add Q&amp;A
                </button>
              </div>
            </div>

            {faqNotice && (
              <div className="bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 text-xs text-amber-950 flex items-center justify-between gap-2">
                <span>{faqNotice}</span>
                <button
                  type="button"
                  onClick={() => setFaqNotice(null)}
                  className="text-amber-900 hover:underline shrink-0"
                >
                  Dismiss
                </button>
              </div>
            )}

            {faqItems.length === 0 ? (
              <div className="p-4 bg-[#faf8f6] border border-dashed border-[#dad5d0] rounded-lg text-xs text-[#6d625a]">
                No FAQ pairs yet. Click <strong>Add Q&amp;A</strong> or paste/import an article containing an H2 &ldquo;Frequently Asked Questions&rdquo; or &ldquo;FAQs&rdquo; section.
              </div>
            ) : (
              <div className="space-y-3">
                {faqItems.map((item, idx) => {
                  const paraCount = item.answer
                    .split(/\n{2,}|\r?\n/)
                    .map((p) => p.trim())
                    .filter(Boolean).length;
                  return (
                    <div
                      key={idx}
                      className="p-4 bg-[#faf8f6] border border-[#e5e0db] rounded-lg space-y-2.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-[#3b332d] tabular-nums">
                          Question {idx + 1} (H3)
                        </span>
                        <div className="flex items-center gap-1">
                          <span className="text-[11px] text-[#6d625a] mr-2 tabular-nums">
                            {paraCount} answer paragraph{paraCount === 1 ? '' : 's'}
                          </span>
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => moveFaqItem(idx, -1)}
                            title="Move up"
                            aria-label={`Move FAQ ${idx + 1} up`}
                            className="p-1 text-[#433b35] hover:bg-[#ebe6e1] rounded disabled:opacity-35"
                          >
                            <ArrowUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === faqItems.length - 1}
                            onClick={() => moveFaqItem(idx, 1)}
                            title="Move down"
                            aria-label={`Move FAQ ${idx + 1} down`}
                            className="p-1 text-[#433b35] hover:bg-[#ebe6e1] rounded disabled:opacity-35"
                          >
                            <ArrowDown className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setFaqItems((prev) => prev.filter((_, i) => i !== idx))}
                            title="Delete FAQ"
                            aria-label={`Delete FAQ ${idx + 1}`}
                            className="p-1 text-red-700 hover:bg-red-50 rounded"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      <input
                        type="text"
                        value={item.question}
                        onChange={(e) =>
                          setFaqItems((prev) =>
                            prev.map((row, i) => (i === idx ? { ...row, question: e.target.value } : row))
                          )
                        }
                        placeholder="Enter question (saved as <h3>)"
                        className="w-full px-3 py-1.5 text-sm font-medium border border-[#d6d0ca] rounded-lg bg-white"
                      />

                      <textarea
                        rows={3}
                        value={item.answer}
                        onChange={(e) =>
                          setFaqItems((prev) =>
                            prev.map((row, i) => (i === idx ? { ...row, answer: e.target.value } : row))
                          )
                        }
                        placeholder="Enter answer. Separate multiple paragraphs with a blank line; every paragraph is preserved as <p>...</p>."
                        className="w-full px-3 py-2 text-sm border border-[#d6d0ca] rounded-lg bg-white leading-relaxed"
                      />
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Featured Image & Schedule & Danger Zone */}
          <div className="bg-white rounded-xl border border-[#e2dfdc] p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-[#181311]">Featured Image</h2>
              <button
                type="button"
                onClick={() => setPicturePickerMode('featured')}
                className="px-3 py-1.5 text-xs font-medium bg-[#f6f4f2] hover:bg-[#ebe6e1] border border-[#dad5d0] rounded-lg"
              >
                Choose from Pictures library
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-start">
              <div className="aspect-video bg-[#f5f2ef] rounded-lg border border-[#e5e0db] overflow-hidden flex items-center justify-center">
                {featuredImageUrl ? (
                  <img
                    src={featuredImageUrl}
                    alt={featuredImageAlt || 'Featured preview'}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <span className="text-xs text-[#7c726a]">No image selected</span>
                )}
              </div>

              <div className="md:col-span-2 space-y-3">
                <div>
                  <label className="block text-xs font-medium text-[#3b332d] mb-1">
                    Alt text (mandatory when image set; distinct from title &amp; caption)
                  </label>
                  <input
                    type="text"
                    value={featuredImageAlt}
                    onChange={(e) => setFeaturedImageAlt(e.target.value)}
                    className="w-full px-3 py-1.5 text-sm border border-[#d6d0ca] rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#3b332d] mb-1">
                    Caption (distinct from alt text &amp; title)
                  </label>
                  <input
                    type="text"
                    value={featuredImageCaption}
                    onChange={(e) => setFeaturedImageCaption(e.target.value)}
                    className="w-full px-3 py-1.5 text-sm border border-[#d6d0ca] rounded-lg"
                  />
                </div>
              </div>
            </div>

            {canPublish && (
              <div className="pt-4 border-t border-[#efece8] flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <label className="text-xs font-medium text-[#3b332d]">Schedule publish:</label>
                  <input
                    type="datetime-local"
                    value={scheduledAt ? scheduledAt.slice(0, 16) : ''}
                    onChange={(e) => setScheduledAt(e.target.value ? new Date(e.target.value).toISOString() : '')}
                    className="px-2.5 py-1 text-xs border border-[#d6d0ca] rounded-lg"
                  />
                  <button
                    type="button"
                    disabled={saving || !scheduledAt}
                    onClick={() => handleSave('scheduled')}
                    className="px-3 py-1.5 text-xs font-medium bg-sky-700 hover:bg-sky-800 text-white rounded-lg disabled:opacity-50"
                  >
                    Schedule
                  </button>
                </div>

                {!isNew && (
                  <button
                    type="button"
                    onClick={handleDeletePost}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-red-700 border border-red-200 hover:bg-red-50 rounded-lg"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Delete post
                  </button>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Right: Live SEO Sidebar & JSON-LD Panel (4 cols) */}
        <aside className="xl:col-span-4 space-y-4">
          <div className="bg-white rounded-xl border border-[#e2dfdc] p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-[#181311]">Live SEO &amp; Publish Checks</h2>
              <span
                className={`font-mono text-sm font-semibold tabular-nums ${
                  seo.blockers.length > 0
                    ? 'text-red-700'
                    : seo.score >= 80
                    ? 'text-emerald-700'
                    : 'text-amber-800'
                }`}
              >
                {seo.score}/100
              </span>
            </div>

            {/* Key Metrics Grid */}
            <div className="grid grid-cols-3 gap-2 text-center bg-[#f8f7f5] border border-[#e5e0db] rounded-lg p-2.5">
              <div>
                <div className="text-[11px] text-[#6d625a]">Words</div>
                <div className="text-sm font-semibold tabular-nums">{seo.wordCount}</div>
              </div>
              <div>
                <div className="text-[11px] text-[#6d625a]">Int. links</div>
                <div className="text-sm font-semibold tabular-nums">{seo.internalLinkCount}</div>
              </div>
              <div>
                <div className="text-[11px] text-[#6d625a]">KW density</div>
                <div className="text-sm font-semibold tabular-nums">{seo.keywordDensityPct}%</div>
              </div>
            </div>

            {/* Blockers */}
            {seo.blockers.length > 0 && (
              <div className="space-y-2">
                <div className="text-xs font-semibold text-red-800">
                  Publish blockers ({seo.blockers.length})
                </div>
                {seo.blockers.map((b) => (
                  <div key={b.id} className="bg-red-50 border border-red-200 rounded-lg p-2.5 text-xs">
                    <div className="flex items-center gap-1.5 font-medium text-red-900">
                      <XCircle className="w-3.5 h-3.5 shrink-0" />
                      {b.label}
                    </div>
                    <div className="text-red-800 mt-0.5">{b.detail}</div>
                  </div>
                ))}
              </div>
            )}

            {/* Warnings */}
            {seo.warnings.length > 0 && (
              <div className="space-y-2">
                <div className="text-xs font-semibold text-amber-900">
                  Warnings ({seo.warnings.length})
                </div>
                {seo.warnings.map((w) => (
                  <div key={w.id} className="bg-amber-50 border border-amber-200 rounded-lg p-2.5 text-xs">
                    <div className="flex items-center gap-1.5 font-medium text-amber-950">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                      {w.label}
                    </div>
                    <div className="text-amber-900 mt-0.5">{w.detail}</div>
                  </div>
                ))}
              </div>
            )}

            {/* Passes */}
            <div className="space-y-1.5">
              <div className="text-xs font-semibold text-emerald-900">
                Passed ({seo.passes.length})
              </div>
              {seo.passes.map((p) => (
                <div key={p.id} className="flex items-start gap-2 text-xs text-[#3b332d]">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 shrink-0 mt-0.5" />
                  <div>
                    <span className="font-medium">{p.label}</span>
                    <span className="text-[#6d625a]"> — {p.detail}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* FAQ & JSON-LD Structured Data Panel */}
          <div className="bg-white rounded-xl border border-[#e2dfdc] p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-[#181311]">JSON-LD &amp; FAQ Schema</h2>
              <button
                type="button"
                onClick={() => setSchemaPanelOpen((v) => !v)}
                className="text-xs font-medium text-[#8a5a22] hover:underline"
              >
                {schemaPanelOpen ? 'Hide JSON' : 'Inspect JSON-LD'}
              </button>
            </div>

            <div className="bg-[#f8f7f5] border border-[#e5e0db] rounded-lg px-3 py-2 text-xs text-[#433b35]">
              FAQPage JSON-LD is synced with the <strong>FAQs</strong> panel ({faqItems.filter((f) => f.question.trim()).length} active question{faqItems.filter((f) => f.question.trim()).length === 1 ? '' : 's'}).
            </div>

            <div>
              <label className="block text-xs font-medium text-[#3b332d] mb-1">
                Custom JSON-LD override (optional object)
              </label>
              <textarea
                rows={3}
                value={schemaOverrideJson}
                onChange={(e) => setSchemaOverrideJson(e.target.value)}
                placeholder='{"@type": "HowTo", "name": "..."}'
                className="w-full px-2.5 py-1.5 text-xs font-mono border border-[#d6d0ca] rounded-lg"
              />
            </div>

            {schemaPanelOpen && (
              <pre className="p-3 bg-[#181311] text-[#e7e1dc] rounded-lg text-[11px] font-mono overflow-auto max-h-64">
                {JSON.stringify(jsonLdGraph, null, 2)}
              </pre>
            )}
          </div>
        </aside>
      </div>

      {/* Link Picker Modal (Internal + External) */}
      {linkModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-[#e2dfdc] w-full max-w-lg overflow-hidden shadow-xl">
            <div className="px-5 py-3.5 bg-[#181311] text-white flex items-center justify-between">
              <h3 className="text-sm font-semibold">Insert Link</h3>
              <button type="button" onClick={() => setLinkModalOpen(false)} className="p-1 rounded hover:bg-white/10">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-4">
              <div className="flex gap-2 p-1 bg-[#f1f1f1] rounded-lg w-fit">
                <button
                  type="button"
                  onClick={() => setLinkTab('internal')}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md ${
                    linkTab === 'internal' ? 'bg-white shadow-xs' : 'text-[#5c534c]'
                  }`}
                >
                  Internal Post Picker
                </button>
                <button
                  type="button"
                  onClick={() => setLinkTab('external')}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md ${
                    linkTab === 'external' ? 'bg-white shadow-xs' : 'text-[#5c534c]'
                  }`}
                >
                  External URL
                </button>
              </div>

              {linkTab === 'internal' ? (
                <div className="space-y-3">
                  <input
                    type="search"
                    value={internalSearch}
                    onChange={(e) => setInternalSearch(e.target.value)}
                    placeholder="Search Tranzesta posts by title or slug..."
                    className="w-full px-3 py-2 text-sm border border-[#d6d0ca] rounded-lg"
                  />
                  <ul className="max-h-60 overflow-y-auto divide-y divide-[#efece8] border border-[#e5e0db] rounded-lg">
                    {allPosts
                      .filter(
                        (p) =>
                          p.id !== initialPost?.id &&
                          (p.h1_title.toLowerCase().includes(internalSearch.toLowerCase()) ||
                            p.slug.toLowerCase().includes(internalSearch.toLowerCase()))
                      )
                      .map((p) => (
                        <li
                          key={p.id}
                          onClick={() => insertInternalLink(p)}
                          className="p-3 hover:bg-[#faf8f6] cursor-pointer"
                        >
                          <div className="text-xs font-medium text-[#181311]">{p.h1_title}</div>
                          <div className="text-[11px] font-mono text-[#8a5a22]">/blog/{p.slug}</div>
                        </li>
                      ))}
                  </ul>
                </div>
              ) : (
                <div className="space-y-3">
                  <div>
                    <label className="block text-xs font-medium text-[#3b332d] mb-1">Destination URL</label>
                    <input
                      type="url"
                      value={externalUrl}
                      onChange={(e) => setExternalUrl(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-[#d6d0ca] rounded-lg"
                    />
                  </div>
                  <div className="space-y-1.5 text-xs text-[#3b332d]">
                    <label className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={externalNewTab}
                        onChange={(e) => setExternalNewTab(e.target.checked)}
                      />
                      Open in new tab (<code className="font-mono">target="_blank"</code>)
                    </label>
                    <label className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={externalNofollow}
                        onChange={(e) => setExternalNofollow(e.target.checked)}
                      />
                      Add <code className="font-mono">rel="nofollow"</code>
                    </label>
                    <label className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={externalSponsored}
                        onChange={(e) => setExternalSponsored(e.target.checked)}
                      />
                      Add <code className="font-mono">rel="sponsored"</code>
                    </label>
                  </div>
                  <button
                    type="button"
                    onClick={insertExternalLink}
                    className="w-full py-2 bg-[#8a5a22] hover:bg-[#73491a] text-white text-xs font-medium rounded-lg"
                  >
                    Apply External Link
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Picture Picker Modal */}
      {picturePickerMode && (
        <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-[#e2dfdc] w-full max-w-3xl max-h-[82vh] flex flex-col overflow-hidden shadow-xl">
            <div className="px-5 py-3.5 bg-[#181311] text-white flex items-center justify-between">
              <h3 className="text-sm font-semibold">
                {picturePickerMode === 'featured' ? 'Select Featured Image' : 'Insert Image into Article'}
              </h3>
              <button type="button" onClick={() => setPicturePickerMode(null)} className="p-1 rounded hover:bg-white/10">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4">
              {pictures.map((pic) => (
                <button
                  key={pic.id}
                  type="button"
                  onClick={() => {
                    if (picturePickerMode === 'featured') {
                      setFeaturedImageId(pic.id);
                      setFeaturedImageUrl(pic.url);
                      if (!featuredImageAlt) setFeaturedImageAlt(pic.alt_text);
                      if (!featuredImageCaption && pic.caption) setFeaturedImageCaption(pic.caption);
                      setFeaturedMeta({
                        width: pic.width,
                        size_bytes: pic.size_bytes,
                        format: pic.format,
                      });
                    } else {
                      editor?.chain().focus().setImage({ src: pic.url, alt: pic.alt_text }).run();
                    }
                    setPicturePickerMode(null);
                  }}
                  className="text-left bg-[#faf8f6] border border-[#e2dfdc] hover:border-[#8a5a22] rounded-lg overflow-hidden transition-colors"
                >
                  <img
                    src={pic.url}
                    alt={pic.alt_text}
                    referrerPolicy="no-referrer"
                    className="w-full aspect-video object-cover"
                  />
                  <div className="p-2.5">
                    <div className="text-xs font-mono truncate text-[#181311]">{pic.filename}</div>
                    <div className="text-[11px] text-[#6d625a] tabular-nums">
                      {pic.width}×{pic.height} · {Math.round(pic.size_bytes / 1024)}KB
                    </div>
                  </div>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Article Live Preview Modal */}
      {previewOpen && (
        <div className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-[#e2dfdc] w-full max-w-3xl max-h-[88vh] flex flex-col overflow-hidden shadow-xl">
            <div className="px-5 py-3.5 bg-[#181311] text-white flex items-center justify-between">
              <div className="text-xs font-mono text-[#c7bdb6]">
                Preview: https://tranzesta.com/blog/{slug || 'draft'}
              </div>
              <button type="button" onClick={() => setPreviewOpen(false)} className="p-1 rounded hover:bg-white/10">
                <X className="w-4 h-4" />
              </button>
            </div>
            <article className="p-8 overflow-y-auto space-y-5">
              <div className="text-xs text-[#6d625a]">
                Home / Blog / {categories[0] || 'Tax Insights'}
              </div>
              <h1 className="text-3xl font-semibold text-[#181311] leading-tight">{h1Title || 'Untitled Post'}</h1>
              {featuredImageUrl && (
                <figure className="space-y-1.5">
                  <img
                    src={featuredImageUrl}
                    alt={featuredImageAlt}
                    referrerPolicy="no-referrer"
                    className="w-full rounded-lg object-cover max-h-80"
                  />
                  {featuredImageCaption && (
                    <figcaption className="text-xs text-[#5c534c] italic">{featuredImageCaption}</figcaption>
                  )}
                </figure>
              )}
              <div
                className="tiptap-editor-content !min-h-0"
                dangerouslySetInnerHTML={{ __html: sanitizePreviewHtml(contentHtml) }}
              />
              {faqItems.some((f) => f.question.trim() && f.answer.trim()) && (
                <div className="tiptap-editor-content !min-h-0">
                  <h2 className="rv in">{faqHeading.trim() || 'Frequently Asked Questions'}</h2>
                  {faqItems
                    .filter((f) => f.question.trim() && f.answer.trim())
                    .map((item, qIdx) => (
                      <Fragment key={qIdx}>
                        <h3>{item.question.trim()}</h3>
                        {item.answer
                          .split(/\n{2,}|\r?\n/)
                          .map((p) => p.trim())
                          .filter(Boolean)
                          .map((para, pIdx) => (
                            <p key={pIdx} className="rv in">
                              {para}
                            </p>
                          ))}
                      </Fragment>
                    ))}
                </div>
              )}
            </article>
          </div>
        </div>
      )}
    </div>
  );
}
