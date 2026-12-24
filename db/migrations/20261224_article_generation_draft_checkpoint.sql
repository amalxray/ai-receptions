-- Local additive checkpoint for a generated draft that could not yet be
-- inserted into platform_articles. This is not applied to Production here.
ALTER TABLE public.article_generation_schedule
  ADD COLUMN IF NOT EXISTS generated_draft JSONB;
