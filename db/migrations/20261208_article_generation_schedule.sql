CREATE TABLE IF NOT EXISTS public.article_generation_schedule (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  topic TEXT NOT NULL,
  category TEXT NOT NULL,
  keywords TEXT[] NOT NULL DEFAULT '{}',
  target_audience TEXT,
  slug TEXT UNIQUE NOT NULL,
  scheduled_at TIMESTAMPTZ NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'generated', 'cancelled', 'failed')),
  generated_article_id UUID REFERENCES public.platform_articles(id) ON DELETE SET NULL,
  locked_at TIMESTAMPTZ,
  last_error TEXT,
  notification_sent_at TIMESTAMPTZ,
  notification_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.article_generation_schedule ENABLE ROW LEVEL SECURITY;
GRANT ALL ON TABLE public.article_generation_schedule TO service_role;

CREATE INDEX IF NOT EXISTS idx_article_generation_schedule_due
  ON public.article_generation_schedule (scheduled_at)
  WHERE status = 'pending';

CREATE INDEX IF NOT EXISTS idx_article_generation_schedule_notifications
  ON public.article_generation_schedule (scheduled_at)
  WHERE status = 'generated' AND notification_sent_at IS NULL;

CREATE OR REPLACE FUNCTION public.claim_due_article_generation_schedule(p_limit INTEGER DEFAULT 3)
RETURNS SETOF public.article_generation_schedule
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.article_generation_schedule
  SET locked_at = NULL, updated_at = now()
  WHERE status = 'pending'
    AND locked_at < now() - INTERVAL '30 minutes';

  RETURN QUERY
  WITH due AS (
    SELECT id
    FROM public.article_generation_schedule
    WHERE status = 'pending'
      AND scheduled_at <= now()
      AND locked_at IS NULL
    ORDER BY scheduled_at, created_at
    FOR UPDATE SKIP LOCKED
    LIMIT GREATEST(1, LEAST(p_limit, 20))
  )
  UPDATE public.article_generation_schedule AS schedule
  SET locked_at = now(), updated_at = now()
  FROM due
  WHERE schedule.id = due.id
  RETURNING schedule.*;
END;
$$;

REVOKE ALL ON FUNCTION public.claim_due_article_generation_schedule(INTEGER) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.claim_due_article_generation_schedule(INTEGER) TO service_role;
