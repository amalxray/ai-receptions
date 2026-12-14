BEGIN;

CREATE TABLE IF NOT EXISTS public.landing_page_media (
    section_key TEXT PRIMARY KEY CHECK (
        section_key IN (
            'imaging_hero',
            'imaging_problem',
            'imaging_diagram',
            'imaging_preview',
            'imaging_for_clinics',
            'imaging_for_centers',
            'imaging_cta_bg'
        )
    ),
    image_url TEXT,
    alt_text TEXT NOT NULL DEFAULT '',
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_by UUID REFERENCES auth.users(id)
);

ALTER TABLE public.landing_page_media ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE ON public.landing_page_media TO service_role;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
    'landing-page-media',
    'landing-page-media',
    TRUE,
    10485760,
    ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif']
)
ON CONFLICT (id) DO UPDATE
SET allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif'];

COMMIT;
