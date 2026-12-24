-- Web Push MVP: browser subscriptions are server-managed only.
ALTER TABLE public.clinic_communication_settings
  ADD COLUMN IF NOT EXISTS web_push_enabled boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS web_push_reminder_hours_before integer NOT NULL DEFAULT 24;

CREATE TABLE IF NOT EXISTS public.push_subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id uuid NOT NULL REFERENCES public.clinics(id) ON DELETE CASCADE,
  patient_id uuid REFERENCES public.patients(id) ON DELETE CASCADE,
  endpoint text NOT NULL UNIQUE,
  p256dh text NOT NULL,
  auth text NOT NULL,
  user_agent text,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_used_at timestamptz,
  is_active boolean NOT NULL DEFAULT true
);

CREATE INDEX IF NOT EXISTS push_subscriptions_patient_active_idx
  ON public.push_subscriptions(patient_id, is_active);
CREATE INDEX IF NOT EXISTS push_subscriptions_clinic_active_idx
  ON public.push_subscriptions(clinic_id, is_active);

ALTER TABLE public.push_subscriptions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.push_subscriptions FROM anon, authenticated;
GRANT ALL ON TABLE public.push_subscriptions TO service_role;

-- Service-role access is intentional: public API routes validate tenancy before
-- writing, while browser roles must never read endpoint or encryption-key data.
