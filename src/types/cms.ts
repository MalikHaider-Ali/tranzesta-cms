export type UserRole = 'Admin' | 'Editor' | 'Writer';

export type PostStatus = 'published' | 'awaiting_approval' | 'draft' | 'scheduled';
export type PostSource = 'auto' | 'manual';
export type SearchIntent = 'Informational' | 'Commercial' | 'Transactional' | 'Navigational';
export type RobotsDirective = 'index, follow' | 'noindex, follow' | 'noindex, nofollow';
export type SchemaType = 'BlogPosting' | 'Article' | 'FAQPage';

export interface UserRecord {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  avatar_url: string | null;
  disabled: boolean;
  mfa_enrolled: boolean;
  mfa_reset_required: boolean;
  invite_pending: boolean;
  invite_token_hint?: string | null;
  last_login_at: string | null;
  created_at: string;
}

export interface SessionUser {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  avatar_url: string | null;
  mfa_verified: boolean;
  mfa_enrolled: boolean;
}

export interface FaqItem {
  question: string;
  answer: string;
}

export interface PostRecord {
  id: string;
  legacy_id?: number | null;
  slug: string;
  h1_title: string;
  seo_title: string;
  meta_description: string;
  excerpt: string;
  content_html: string;
  preserve_raw_html: boolean;
  canonical_url: string;
  primary_keyword: string;
  secondary_keywords: string[];
  search_intent: SearchIntent;
  categories: string[];
  robots: RobotsDirective;
  schema_type: SchemaType;
  schema_override_json: string;
  faq_heading?: string;
  faq_items: FaqItem[];
  featured_image_id: string | null;
  featured_image_url: string;
  featured_image_alt: string;
  featured_image_caption: string;
  featured_image_width?: number;
  featured_image_size_bytes?: number;
  featured_image_format?: string;
  status: PostStatus;
  source: PostSource;
  has_unpublished_changes: boolean;
  published_at: string | null;
  scheduled_at: string | null;
  created_at: string;
  updated_at: string;
  author_id: string;
  author_name: string;
  external_id?: string | null;
}

export interface ContactEnquiry {
  id: string;
  name: string;
  email: string;
  topic: string;
  lives_in: 'US' | 'UK' | 'UAE' | 'Other';
  message: string;
  status: 'new' | 'handled';
  internal_notes: string;
  source_page: string;
  received_at: string;
  handled_at: string | null;
}

export interface RedirectRule {
  id: string;
  source_path: string;
  target_path: string;
  status_code: 301;
  reason: 'manual' | 'slug_change' | 'post_deleted';
  created_by: string;
  created_at: string;
}

export interface PictureAsset {
  id: string;
  filename: string;
  url: string;
  alt_text: string;
  caption: string;
  width: number;
  height: number;
  size_bytes: number;
  format: string;
  uploaded_by: string;
  created_at: string;
  used_in_posts?: Array<{ id: string; h1_title: string; slug: string }>;
}

export interface AuditLogEntry {
  id: string;
  actor_id: string;
  actor_email: string;
  actor_role: UserRole | 'Automation' | 'Public';
  action: string;
  entity_type: 'post' | 'contact' | 'redirect' | 'picture' | 'user' | 'auth' | 'publish';
  entity_id: string;
  summary: string;
  created_at: string;
}

export interface PublishRun {
  id: string;
  status: 'succeeded' | 'running' | 'failed' | 'pr_opened';
  triggered_by: string;
  branch_name: string;
  pr_url: string | null;
  commit_sha: string | null;
  posts_exported: number;
  redirects_exported: number;
  notes: string;
  created_at: string;
  completed_at: string | null;
}

export interface SeoCheckItem {
  id: string;
  label: string;
  status: 'pass' | 'warn' | 'block';
  detail: string;
}

export interface SeoAnalysisResult {
  score: number;
  wordCount: number;
  internalLinkCount: number;
  seoTitleChars: number;
  seoTitlePixels: number;
  metaDescChars: number;
  metaDescPixels: number;
  keywordDensityPct: number;
  keywordInFirst100: boolean;
  blockers: SeoCheckItem[];
  warnings: SeoCheckItem[];
  passes: SeoCheckItem[];
  canPublish: boolean;
}
