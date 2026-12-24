CREATE TABLE IF NOT EXISTS public.platform_notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES auth.users(id),
  type TEXT NOT NULL,
  title TEXT NOT NULL,
  message TEXT,
  link TEXT,
  read_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT now()
);

ALTER TABLE public.platform_notifications ENABLE ROW LEVEL SECURITY;
GRANT ALL ON TABLE public.platform_notifications TO service_role;

CREATE INDEX IF NOT EXISTS idx_platform_notifications_unread
  ON public.platform_notifications (user_id, created_at DESC)
  WHERE read_at IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_platform_notifications_deduplicate
  ON public.platform_notifications (user_id, type, link);
