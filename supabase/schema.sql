-- ============================================================================
-- Tranzesta CMS — Production PostgreSQL Schema for Supabase
-- Single Source of Truth for Posts, Contacts, Redirects, Pictures, Rate Limits
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TYPE cms_role AS ENUM ('Admin', 'Editor', 'Writer');
CREATE TYPE post_status AS ENUM ('published', 'awaiting_approval', 'draft', 'scheduled');
CREATE TYPE post_source AS ENUM ('auto', 'manual');
CREATE TYPE contact_status AS ENUM ('new', 'handled');
CREATE TYPE redirect_reason AS ENUM ('manual', 'slug_change', 'post_deleted');

-- ----------------------------------------------------------------------------
-- 1. Staff Profiles (linked strictly to Supabase auth.users; no public signup)
-- ----------------------------------------------------------------------------
CREATE TABLE public.cms_users (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL,
  role cms_role NOT NULL DEFAULT 'Writer',
  avatar_url TEXT,
  disabled BOOLEAN NOT NULL DEFAULT FALSE,
  mfa_enrolled BOOLEAN NOT NULL DEFAULT FALSE,
  mfa_reset_required BOOLEAN NOT NULL DEFAULT FALSE,
  last_login_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ----------------------------------------------------------------------------
-- 2. Pictures Library (Supabase Storage bucket: tranzesta-media)
-- ----------------------------------------------------------------------------
CREATE TABLE public.pictures (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  filename TEXT NOT NULL,
  storage_path TEXT NOT NULL UNIQUE,
  public_url TEXT NOT NULL,
  alt_text TEXT NOT NULL CHECK (char_length(trim(alt_text)) > 0),
  caption TEXT NOT NULL DEFAULT '',
  width INTEGER NOT NULL CHECK (width > 0),
  height INTEGER NOT NULL CHECK (height > 0),
  size_bytes INTEGER NOT NULL CHECK (size_bytes > 0),
  format TEXT NOT NULL DEFAULT 'webp',
  uploaded_by UUID REFERENCES public.cms_users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ----------------------------------------------------------------------------
-- 3. Blog Posts (Single Source of Truth)
-- ----------------------------------------------------------------------------
CREATE TABLE public.posts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  legacy_id INTEGER UNIQUE,
  slug TEXT NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9-]+$' AND char_length(slug) <= 75),
  h1_title TEXT NOT NULL CHECK (char_length(trim(h1_title)) > 0),
  seo_title TEXT NOT NULL DEFAULT '',
  meta_description TEXT NOT NULL DEFAULT '',
  excerpt TEXT NOT NULL DEFAULT '',
  content_html TEXT NOT NULL DEFAULT '',
  preserve_raw_html BOOLEAN NOT NULL DEFAULT FALSE,
  canonical_url TEXT NOT NULL DEFAULT '',
  primary_keyword TEXT NOT NULL DEFAULT '',
  secondary_keywords TEXT[] NOT NULL DEFAULT '{}',
  search_intent TEXT NOT NULL DEFAULT 'Informational',
  categories TEXT[] NOT NULL DEFAULT '{}',
  robots TEXT NOT NULL DEFAULT 'index, follow',
  schema_type TEXT NOT NULL DEFAULT 'BlogPosting',
  schema_override_json TEXT NOT NULL DEFAULT '',
  faq_heading TEXT NOT NULL DEFAULT 'Frequently Asked Questions',
  faq_items JSONB NOT NULL DEFAULT '[]'::jsonb,
  featured_image_id UUID REFERENCES public.pictures(id) ON DELETE SET NULL,
  featured_image_url TEXT NOT NULL DEFAULT '',
  featured_image_alt TEXT NOT NULL DEFAULT '',
  featured_image_caption TEXT NOT NULL DEFAULT '',
  status post_status NOT NULL DEFAULT 'draft',
  source post_source NOT NULL DEFAULT 'manual',
  has_unpublished_changes BOOLEAN NOT NULL DEFAULT TRUE,
  external_id TEXT UNIQUE,
  published_at TIMESTAMPTZ,
  scheduled_at TIMESTAMPTZ,
  author_id UUID REFERENCES public.cms_users(id) ON DELETE SET NULL,
  author_name TEXT NOT NULL DEFAULT 'Editorial Team',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT published_requires_seo_and_alt CHECK (
    status <> 'published' OR (
      char_length(trim(seo_title)) > 0
      AND char_length(trim(h1_title)) > 0
      AND (featured_image_url = '' OR char_length(trim(featured_image_alt)) > 0)
    )
  )
);

CREATE INDEX idx_posts_status ON public.posts(status);
CREATE INDEX idx_posts_published_at ON public.posts(published_at DESC);
CREATE INDEX idx_posts_unpublished ON public.posts(has_unpublished_changes) WHERE has_unpublished_changes = TRUE;

CREATE TABLE public.post_revisions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id UUID NOT NULL REFERENCES public.posts(id) ON DELETE CASCADE,
  snapshot JSONB NOT NULL,
  edited_by UUID REFERENCES public.cms_users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ----------------------------------------------------------------------------
-- 4. Redirects (301 permanent; DB trigger blocks chains, loops & external URLs)
-- ----------------------------------------------------------------------------
CREATE TABLE public.redirects (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  source_path TEXT NOT NULL UNIQUE CHECK (source_path ~ '^/[a-zA-Z0-9/_-]*$'),
  target_path TEXT NOT NULL CHECK (target_path ~ '^/[a-zA-Z0-9/_-]*$' AND target_path <> source_path),
  status_code SMALLINT NOT NULL DEFAULT 301 CHECK (status_code = 301),
  reason redirect_reason NOT NULL DEFAULT 'manual',
  created_by TEXT NOT NULL DEFAULT 'Editorial Team',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE OR REPLACE FUNCTION public.validate_redirect_chain()
RETURNS TRIGGER AS $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.redirects r
    WHERE r.source_path = NEW.target_path AND r.id <> NEW.id
  ) THEN
    RAISE EXCEPTION 'Redirect chain or loop detected: target % already redirects elsewhere', NEW.target_path;
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.redirects r
    WHERE r.target_path = NEW.source_path AND r.id <> NEW.id
  ) THEN
    RAISE EXCEPTION 'Redirect chain detected: an existing rule already sends visitors to %', NEW.source_path;
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_validate_redirect_chain
BEFORE INSERT OR UPDATE ON public.redirects
FOR EACH ROW EXECUTE FUNCTION public.validate_redirect_chain();

-- ----------------------------------------------------------------------------
-- 5. Contact Enquiries (12-month automatic deletion policy)
-- ----------------------------------------------------------------------------
CREATE TABLE public.contact_enquiries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  topic TEXT NOT NULL,
  lives_in TEXT NOT NULL CHECK (lives_in IN ('US', 'UK', 'UAE', 'Other')),
  message TEXT NOT NULL,
  status contact_status NOT NULL DEFAULT 'new',
  internal_notes TEXT NOT NULL DEFAULT '',
  source_page TEXT NOT NULL DEFAULT '/contact',
  ip_hash TEXT,
  received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  handled_at TIMESTAMPTZ
);

CREATE INDEX idx_contacts_status_received ON public.contact_enquiries(status, received_at DESC);

CREATE OR REPLACE FUNCTION public.purge_expired_contacts()
RETURNS INTEGER AS $$
DECLARE
  deleted_count INTEGER;
BEGIN
  DELETE FROM public.contact_enquiries
  WHERE received_at < NOW() - INTERVAL '12 months';
  GET DIAGNOSTICS deleted_count = ROW_COUNT;
  RETURN deleted_count;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Enable pg_cron in Supabase Dashboard -> Extensions, then run:
-- SELECT cron.schedule('purge-tranzesta-contacts-12m', '0 3 * * *', $$SELECT public.purge_expired_contacts();$$);

-- ----------------------------------------------------------------------------
-- 6. Postgres-Backed Atomic Rate Limiting (Zero in-memory Maps)
-- ----------------------------------------------------------------------------
CREATE TABLE public.rate_limits (
  key TEXT PRIMARY KEY,
  hits TIMESTAMPTZ[] NOT NULL DEFAULT '{}',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE OR REPLACE FUNCTION public.check_rate_limit(
  p_key TEXT,
  p_max INTEGER,
  p_window_seconds INTEGER
)
RETURNS TABLE(allowed BOOLEAN, retry_after_sec INTEGER) AS $$
DECLARE
  v_now TIMESTAMPTZ := NOW();
  v_cutoff TIMESTAMPTZ := v_now - make_interval(secs => p_window_seconds);
  v_recent TIMESTAMPTZ[];
  v_oldest TIMESTAMPTZ;
BEGIN
  INSERT INTO public.rate_limits(key, hits, updated_at)
  VALUES (p_key, '{}', v_now)
  ON CONFLICT (key) DO NOTHING;

  SELECT COALESCE(array_agg(ts ORDER BY ts), '{}')
  INTO v_recent
  FROM public.rate_limits rl, unnest(rl.hits) AS ts
  WHERE rl.key = p_key AND ts > v_cutoff;

  IF COALESCE(array_length(v_recent, 1), 0) >= p_max THEN
    v_oldest := v_recent[1];
    RETURN QUERY SELECT FALSE, GREATEST(1, CEIL(EXTRACT(EPOCH FROM (v_oldest + make_interval(secs => p_window_seconds) - v_now)))::INTEGER);
    RETURN;
  END IF;

  v_recent := array_append(v_recent, v_now);
  UPDATE public.rate_limits
  SET hits = v_recent, updated_at = v_now
  WHERE key = p_key;

  RETURN QUERY SELECT TRUE, 0;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- ----------------------------------------------------------------------------
-- 7. Automation Idempotency, Publish Runs & Audit Logs
-- ----------------------------------------------------------------------------
CREATE TABLE public.automation_idempotency (
  idempotency_key TEXT PRIMARY KEY,
  post_id UUID NOT NULL REFERENCES public.posts(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE public.publish_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  status TEXT NOT NULL CHECK (status IN ('running', 'pr_opened', 'succeeded', 'failed')),
  triggered_by TEXT NOT NULL,
  branch_name TEXT NOT NULL,
  pr_url TEXT,
  commit_sha TEXT,
  posts_exported INTEGER NOT NULL DEFAULT 0,
  redirects_exported INTEGER NOT NULL DEFAULT 0,
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ
);

CREATE TABLE public.audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id UUID,
  actor_email TEXT NOT NULL,
  actor_role TEXT NOT NULL,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  summary TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_audit_created_at ON public.audit_logs(created_at DESC);
