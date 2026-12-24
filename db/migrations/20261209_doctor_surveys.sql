CREATE TABLE public.survey_responses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  survey_slug TEXT NOT NULL,
  doctor_name TEXT NOT NULL,
  doctor_name_normalized TEXT NOT NULL,
  answers JSONB NOT NULL,
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  clinic_id UUID NOT NULL REFERENCES public.clinics(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_survey_responses_slug ON public.survey_responses(survey_slug);
CREATE INDEX idx_survey_responses_clinic ON public.survey_responses(clinic_id);
CREATE INDEX idx_survey_responses_name ON public.survey_responses(doctor_name_normalized);

ALTER TABLE public.survey_responses ENABLE ROW LEVEL SECURITY;

CREATE POLICY survey_responses_read ON public.survey_responses
  FOR SELECT USING (
    clinic_id IN (
      SELECT clinic_id FROM public.clinic_users WHERE user_id = auth.uid()
    )
  );

CREATE POLICY survey_responses_insert ON public.survey_responses
  FOR INSERT WITH CHECK (true);

GRANT SELECT ON public.survey_responses TO authenticated;
GRANT INSERT ON public.survey_responses TO anon, authenticated, service_role;
