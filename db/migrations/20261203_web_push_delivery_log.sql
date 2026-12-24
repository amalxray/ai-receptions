-- Web Push delivery audit. Kept separate so existing notification channels and
-- notification_queue constraints remain unchanged.
CREATE TABLE IF NOT EXISTS public.web_push_delivery_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id uuid NOT NULL REFERENCES public.clinics(id) ON DELETE CASCADE,
  patient_id uuid NOT NULL REFERENCES public.patients(id) ON DELETE CASCADE,
  appointment_id uuid REFERENCES public.appointments(id) ON DELETE SET NULL,
  channel text NOT NULL DEFAULT 'web_push' CHECK (channel = 'web_push'),
  status text NOT NULL CHECK (status IN ('sent', 'failed', 'gone', 'skipped')),
  error text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS web_push_delivery_log_appointment_idx
  ON public.web_push_delivery_log(appointment_id, created_at);

ALTER TABLE public.web_push_delivery_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.web_push_delivery_log FROM anon, authenticated;
GRANT ALL ON TABLE public.web_push_delivery_log TO service_role;
