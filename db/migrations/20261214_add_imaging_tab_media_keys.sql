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
            'imaging_ai_analysis',
            'imaging_tab_overview',
            'imaging_tab_panorama',
            'imaging_tab_cbct',
            'imaging_tab_report',
            'imaging_tab_treatment'
        )
    );

INSERT INTO public.landing_page_media (section_key, image_url, alt_text, is_active)
VALUES
    ('imaging_tab_overview', NULL, 'لقطة توضيحية لنظرة عامة على ملف مريض تجريبي', TRUE),
    ('imaging_tab_panorama', NULL, 'صورة بانوراما توضيحية في ملف مريض تجريبي', TRUE),
    ('imaging_tab_cbct', NULL, 'صورة طبقي CT توضيحية في ملف مريض تجريبي', TRUE),
    ('imaging_tab_report', NULL, 'لقطة توضيحية لتقرير أشعة تجريبي', TRUE),
    ('imaging_tab_treatment', NULL, 'لقطة توضيحية لخطة علاج تجريبية', TRUE)
ON CONFLICT (section_key) DO NOTHING;

COMMIT;
