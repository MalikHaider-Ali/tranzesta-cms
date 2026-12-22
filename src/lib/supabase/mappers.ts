import type {
  AuditLogEntry,
  ContactEnquiry,
  FaqItem,
  PictureAsset,
  PostRecord,
  PostSource,
  PostStatus,
  PublishRun,
  RedirectRule,
  RobotsDirective,
  SchemaType,
  SearchIntent,
  UserRecord,
  UserRole,
} from '@/types/cms';

export function mapUserRow(row: Record<string, unknown>): UserRecord {
  return {
    id: String(row.id),
    email: String(row.email || ''),
    name: String(row.full_name || ''),
    role: (row.role as UserRole) || 'Writer',
    avatar_url: (row.avatar_url as string | null) ?? null,
    disabled: Boolean(row.disabled),
    mfa_enrolled: Boolean(row.mfa_enrolled),
    mfa_reset_required: Boolean(row.mfa_reset_required),
    invite_pending: !row.mfa_enrolled && !row.last_login_at,
    last_login_at: (row.last_login_at as string | null) ?? null,
    created_at: String(row.created_at || new Date().toISOString()),
  };
}

export function mapPostRow(
  row: Record<string, unknown>,
  picMeta?: { width?: number; size_bytes?: number; format?: string } | null
): PostRecord {
  return {
    id: String(row.id),
    legacy_id: (row.legacy_id as number | null) ?? null,
    slug: String(row.slug || ''),
    h1_title: String(row.h1_title || ''),
    seo_title: String(row.seo_title || ''),
    meta_description: String(row.meta_description || ''),
    excerpt: String(row.excerpt || ''),
    content_html: String(row.content_html || ''),
    preserve_raw_html: Boolean(row.preserve_raw_html),
    canonical_url: String(row.canonical_url || ''),
    primary_keyword: String(row.primary_keyword || ''),
    secondary_keywords: Array.isArray(row.secondary_keywords)
      ? (row.secondary_keywords as string[])
      : [],
    search_intent: (row.search_intent as SearchIntent) || 'Informational',
    categories: Array.isArray(row.categories) ? (row.categories as string[]) : [],
    robots: (row.robots as RobotsDirective) || 'index, follow',
    schema_type: (row.schema_type as SchemaType) || 'BlogPosting',
    schema_override_json: String(row.schema_override_json || ''),
    faq_heading: String(row.faq_heading || 'Frequently Asked Questions'),
    faq_items: Array.isArray(row.faq_items) ? (row.faq_items as FaqItem[]) : [],
    featured_image_id: (row.featured_image_id as string | null) ?? null,
    featured_image_url: String(row.featured_image_url || ''),
    featured_image_alt: String(row.featured_image_alt || ''),
    featured_image_caption: String(row.featured_image_caption || ''),
    featured_image_width: picMeta?.width,
    featured_image_size_bytes: picMeta?.size_bytes,
    featured_image_format: picMeta?.format,
    status: (row.status as PostStatus) || 'draft',
    source: (row.source as PostSource) || 'manual',
    has_unpublished_changes: Boolean(row.has_unpublished_changes),
    published_at: (row.published_at as string | null) ?? null,
    scheduled_at: (row.scheduled_at as string | null) ?? null,
    created_at: String(row.created_at || new Date().toISOString()),
    updated_at: String(row.updated_at || new Date().toISOString()),
    author_id: String(row.author_id || ''),
    author_name: String(row.author_name || 'Editorial Team'),
    external_id: (row.external_id as string | null) ?? null,
  };
}

export function mapPictureRow(
  row: Record<string, unknown>,
  usedInPosts: Array<{ id: string; h1_title: string; slug: string }> = []
): PictureAsset {
  return {
    id: String(row.id),
    filename: String(row.filename || ''),
    url: String(row.public_url || ''),
    alt_text: String(row.alt_text || ''),
    caption: String(row.caption || ''),
    width: Number(row.width || 0),
    height: Number(row.height || 0),
    size_bytes: Number(row.size_bytes || 0),
    format: String(row.format || 'webp'),
    uploaded_by: String(row.uploaded_by || ''),
    created_at: String(row.created_at || new Date().toISOString()),
    used_in_posts: usedInPosts,
  };
}

export function mapRedirectRow(row: Record<string, unknown>): RedirectRule {
  return {
    id: String(row.id),
    source_path: String(row.source_path || ''),
    target_path: String(row.target_path || ''),
    status_code: 301,
    reason: (row.reason as RedirectRule['reason']) || 'manual',
    created_by: String(row.created_by || 'Editorial Team'),
    created_at: String(row.created_at || new Date().toISOString()),
  };
}

export function mapContactRow(row: Record<string, unknown>): ContactEnquiry {
  return {
    id: String(row.id),
    name: String(row.name || ''),
    email: String(row.email || ''),
    topic: String(row.topic || ''),
    lives_in: (row.lives_in as ContactEnquiry['lives_in']) || 'Other',
    message: String(row.message || ''),
    status: (row.status as ContactEnquiry['status']) || 'new',
    internal_notes: String(row.internal_notes || ''),
    source_page: String(row.source_page || '/contact'),
    received_at: String(row.received_at || new Date().toISOString()),
    handled_at: (row.handled_at as string | null) ?? null,
  };
}

export function mapPublishRunRow(row: Record<string, unknown>): PublishRun {
  return {
    id: String(row.id),
    status: (row.status as PublishRun['status']) || 'running',
    triggered_by: String(row.triggered_by || ''),
    branch_name: String(row.branch_name || ''),
    pr_url: (row.pr_url as string | null) ?? null,
    commit_sha: (row.commit_sha as string | null) ?? null,
    posts_exported: Number(row.posts_exported || 0),
    redirects_exported: Number(row.redirects_exported || 0),
    notes: String(row.notes || ''),
    created_at: String(row.created_at || new Date().toISOString()),
    completed_at: (row.completed_at as string | null) ?? null,
  };
}

export function mapAuditLogRow(row: Record<string, unknown>): AuditLogEntry {
  return {
    id: String(row.id),
    actor_id: String(row.actor_id || ''),
    actor_email: String(row.actor_email || ''),
    actor_role: (row.actor_role as AuditLogEntry['actor_role']) || 'Editorial Team',
    action: String(row.action || ''),
    entity_type: (row.entity_type as AuditLogEntry['entity_type']) || 'post',
    entity_id: String(row.entity_id || ''),
    summary: String(row.summary || ''),
    created_at: String(row.created_at || new Date().toISOString()),
  };
}
