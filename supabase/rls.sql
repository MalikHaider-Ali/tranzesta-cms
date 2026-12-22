-- ============================================================================
-- Tranzesta CMS — Supabase Row Level Security (RLS) & Storage Policies
-- Enforces BOTH Role (Admin / Editor / Writer) AND TOTP MFA (aal2) at DB layer
-- ============================================================================

ALTER TABLE public.cms_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pictures ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.posts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.post_revisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.redirects ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.contact_enquiries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rate_limits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.automation_idempotency ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.publish_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

-- Helper functions evaluated inside RLS policies
CREATE OR REPLACE FUNCTION public.has_mfa_aal2()
RETURNS BOOLEAN AS $$
  SELECT COALESCE((auth.jwt() ->> 'aal') = 'aal2', FALSE);
$$ LANGUAGE sql STABLE;

CREATE OR REPLACE FUNCTION public.current_cms_role()
RETURNS cms_role AS $$
  SELECT role FROM public.cms_users
  WHERE id = auth.uid() AND disabled = FALSE AND mfa_reset_required = FALSE;
$$ LANGUAGE sql STABLE SECURITY DEFINER;

CREATE OR REPLACE FUNCTION public.is_active_cms_staff()
RETURNS BOOLEAN AS $$
  SELECT public.has_mfa_aal2() AND EXISTS (
    SELECT 1 FROM public.cms_users
    WHERE id = auth.uid() AND disabled = FALSE AND mfa_reset_required = FALSE
  );
$$ LANGUAGE sql STABLE SECURITY DEFINER;

-- ----------------------------------------------------------------------------
-- cms_users
-- ----------------------------------------------------------------------------
CREATE POLICY "Staff can read own profile pre-MFA or full directory post-MFA"
  ON public.cms_users FOR SELECT
  USING (id = auth.uid() OR public.is_active_cms_staff());

CREATE POLICY "Staff can confirm own initial MFA enrollment flag"
  ON public.cms_users FOR UPDATE
  USING (id = auth.uid() AND public.has_mfa_aal2() AND disabled = FALSE)
  WITH CHECK (
    id = auth.uid()
    AND public.has_mfa_aal2()
    AND role = (SELECT role FROM public.cms_users WHERE id = auth.uid())
    AND disabled = (SELECT disabled FROM public.cms_users WHERE id = auth.uid())
  );

CREATE POLICY "Only Admins with MFA can create or modify any staff user"
  ON public.cms_users FOR ALL
  USING (public.has_mfa_aal2() AND public.current_cms_role() = 'Admin')
  WITH CHECK (public.has_mfa_aal2() AND public.current_cms_role() = 'Admin');

-- ----------------------------------------------------------------------------
-- posts & post_revisions
-- ----------------------------------------------------------------------------
CREATE POLICY "Active MFA staff can read all posts"
  ON public.posts FOR SELECT
  USING (public.is_active_cms_staff());

CREATE POLICY "Writers can insert drafts or awaiting_approval only"
  ON public.posts FOR INSERT
  WITH CHECK (
    public.is_active_cms_staff()
    AND (
      public.current_cms_role() IN ('Admin', 'Editor')
      OR (public.current_cms_role() = 'Writer' AND status IN ('draft', 'awaiting_approval'))
    )
  );

CREATE POLICY "Writers update drafts/awaiting_approval; Editors/Admins can publish"
  ON public.posts FOR UPDATE
  USING (public.is_active_cms_staff())
  WITH CHECK (
    public.is_active_cms_staff()
    AND (
      public.current_cms_role() IN ('Admin', 'Editor')
      OR (public.current_cms_role() = 'Writer' AND status IN ('draft', 'awaiting_approval'))
    )
  );

CREATE POLICY "Only Admins and Editors can delete posts"
  ON public.posts FOR DELETE
  USING (public.has_mfa_aal2() AND public.current_cms_role() IN ('Admin', 'Editor'));

CREATE POLICY "Active MFA staff read post revisions"
  ON public.post_revisions FOR SELECT
  USING (public.is_active_cms_staff());

CREATE POLICY "Active MFA staff append post revisions"
  ON public.post_revisions FOR INSERT
  WITH CHECK (public.is_active_cms_staff());

-- ----------------------------------------------------------------------------
-- pictures
-- ----------------------------------------------------------------------------
CREATE POLICY "Active MFA staff can view pictures"
  ON public.pictures FOR SELECT
  USING (public.is_active_cms_staff());

CREATE POLICY "Active MFA staff can upload and update picture metadata"
  ON public.pictures FOR INSERT
  WITH CHECK (public.is_active_cms_staff());

CREATE POLICY "Active MFA staff can update picture alt/caption"
  ON public.pictures FOR UPDATE
  USING (public.is_active_cms_staff());

CREATE POLICY "Admins and Editors can delete unused pictures"
  ON public.pictures FOR DELETE
  USING (public.has_mfa_aal2() AND public.current_cms_role() IN ('Admin', 'Editor'));

-- ----------------------------------------------------------------------------
-- redirects
-- ----------------------------------------------------------------------------
CREATE POLICY "Active MFA staff can view redirects"
  ON public.redirects FOR SELECT
  USING (public.is_active_cms_staff());

CREATE POLICY "Admins and Editors manage redirects"
  ON public.redirects FOR ALL
  USING (public.has_mfa_aal2() AND public.current_cms_role() IN ('Admin', 'Editor'))
  WITH CHECK (public.has_mfa_aal2() AND public.current_cms_role() IN ('Admin', 'Editor'));

-- ----------------------------------------------------------------------------
-- contact_enquiries (public form writes via service_role API route only)
-- ----------------------------------------------------------------------------
CREATE POLICY "Admins and Editors read contact enquiries"
  ON public.contact_enquiries FOR SELECT
  USING (public.has_mfa_aal2() AND public.current_cms_role() IN ('Admin', 'Editor'));

CREATE POLICY "Admins and Editors update contact enquiries"
  ON public.contact_enquiries FOR UPDATE
  USING (public.has_mfa_aal2() AND public.current_cms_role() IN ('Admin', 'Editor'));

CREATE POLICY "Only Admins delete contact enquiries manually"
  ON public.contact_enquiries FOR DELETE
  USING (public.has_mfa_aal2() AND public.current_cms_role() = 'Admin');

-- ----------------------------------------------------------------------------
-- rate_limits & automation_idempotency: service_role only (no client policies)
-- ----------------------------------------------------------------------------

-- ----------------------------------------------------------------------------
-- audit_logs & publish_runs
-- ----------------------------------------------------------------------------
CREATE POLICY "Admins and Editors read audit logs"
  ON public.audit_logs FOR SELECT
  USING (public.has_mfa_aal2() AND public.current_cms_role() IN ('Admin', 'Editor'));

CREATE POLICY "Active MFA staff insert audit logs"
  ON public.audit_logs FOR INSERT
  WITH CHECK (public.is_active_cms_staff());

CREATE POLICY "Active MFA staff read publish runs"
  ON public.publish_runs FOR SELECT
  USING (public.is_active_cms_staff());

CREATE POLICY "Admins and Editors trigger publish runs"
  ON public.publish_runs FOR INSERT
  WITH CHECK (public.has_mfa_aal2() AND public.current_cms_role() IN ('Admin', 'Editor'));

-- ----------------------------------------------------------------------------
-- Supabase Storage Bucket & Policies (tranzesta-media)
-- ----------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public)
VALUES ('tranzesta-media', 'tranzesta-media', TRUE)
ON CONFLICT (id) DO NOTHING;

CREATE POLICY "Public read access for published Tranzesta media"
  ON storage.objects FOR SELECT
  USING (bucket_id = 'tranzesta-media');

CREATE POLICY "Active MFA staff upload Tranzesta media"
  ON storage.objects FOR INSERT
  WITH CHECK (bucket_id = 'tranzesta-media' AND public.is_active_cms_staff());

CREATE POLICY "Admins and Editors delete Tranzesta media"
  ON storage.objects FOR DELETE
  USING (
    bucket_id = 'tranzesta-media'
    AND public.has_mfa_aal2()
    AND public.current_cms_role() IN ('Admin', 'Editor')
  );
