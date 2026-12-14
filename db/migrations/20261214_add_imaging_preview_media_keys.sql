BEGIN;

ALTER TABLE public.landing_page_media
    DROP CONSTRAINT IF EXISTS landing_page_media_section_key_check;

ALTER TABLE public.landing_page_media
    ADD CONSTRAINT landing_page_media_section_key_check CHECK (
        section_key IN (
            'imaging_hero',
            'imaging_problem',
            'imaging_diagram',
            'imaging_preview',
            'imaging_panorama_preview',
            'imaging_cbct_preview',
            'imaging_for_clinics',
            'imaging_for_centers',
            'imaging_cta_bg',
            'imaging_ai_analysis'
        )
    );

INSERT INTO public.landing_page_media (section_key, image_url, alt_text, is_active)
VALUES
    ('imaging_panorama_preview', NULL, 'صورة أشعة بانورامية تجريبية', TRUE),
    ('imaging_cbct_preview', NULL, 'صورة CBCT تجريبية', TRUE)
ON CONFLICT (section_key) DO NOTHING;

COMMIT;
