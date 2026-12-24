-- AI article generation and manual review workflow for platform articles.
ALTER TABLE public.platform_articles
  ADD COLUMN IF NOT EXISTS reviewed_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS ai_generated BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS generation_prompt TEXT,
  ADD COLUMN IF NOT EXISTS seo_title TEXT,
  ADD COLUMN IF NOT EXISTS seo_description TEXT;

ALTER TABLE public.platform_articles
  DROP CONSTRAINT IF EXISTS platform_articles_status_check;

ALTER TABLE public.platform_articles
  ADD CONSTRAINT platform_articles_status_check
  CHECK (status IN ('draft', 'pending_review', 'published', 'rejected', 'archived'));
