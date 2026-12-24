# Dentairec Activation & Retention — Local Review

## Existing signals

- `registration_started` is sent to GA4 by the registration UI.
- `registration_completed` is sent to GA4 and persisted in `growth_acquisition_events`; the server record carries a clinic-derived `source_key` plus source and UTM fields. `clinic_registered` is also written to server logs, not to a queryable event table.
- Setup readiness is already computed by `/api/clinic/setup-status` from clinic profile, providers, services, schedules, and assignments. AI settings, public conversations, and appointments are stored in existing tables.
- The new milestone instrumentation below persists setup completion, AI reception activation, first public patient conversation, and first booking. Return/inactivity remain derived measures.

## Local implementation

- Added an aggregate Activation & Retention summary to the existing Growth Intelligence admin API and page. The route remains behind `requirePlatformAdmin`.
- The report reads only clinic identifiers, timestamps, setup fields, session markers, and attribution fields; it returns aggregate counts/rates and grouped attribution only. It does not select patient names, contact data, message content, or appointment details.
- Each milestone includes rate vs registered clinics and co-occurrence with the previous milestone plus its gap count; exact historical order is not available for inferred milestones.
- Setup completion reuses the existing setup checklist. AI reception is inferred from an active settings row or a public AI session. First patient conversation is inferred from a `public:` conversation session; first booking is inferred from an appointment row.
- `clinic_returned` is defined as booking/conversation activity at least 7 days after registration. `clinic_inactive` is limited to clinics at least 30 days old with no booking/conversation activity in the last 30 days. Eligibility denominators are shown.
- Acquisition source and UTM groups come from existing `registration_completed` records when available. No database schema or migration was changed.

## Validation and limits

- Targeted unit tests: `activation-retention.test.ts`, `growth-acquisition-admin.test.ts`, and `growth-intelligence-page.test.tsx` — 5 tests passed.
- TypeScript validation: `tsc --noEmit --pretty false` passed.
- The dashboard remains an on-demand aggregate and was not backfilled. Its setup/AI stage counts and return/inactive measures are still derived; the new milestone events provide timestamps only from when these local changes are deployed. No commit, push, migration application, or deployment was performed.

## Growth event instrumentation (local follow-up)

- `clinic_registered` is recorded after the clinic, trial subscription, and owner membership succeed; registration source/UTM are passed from the existing sanitized attribution.
- `clinic_setup_completed` is recorded only when the existing setup-status checklist returns ready.
- `first_patient_conversation` is recorded after a public patient conversation exists. `first_booking_created` is recorded after successful appointment inserts in the API/service creation paths.
- `growth_acquisition_events.event_type` has a CHECK constraint that excludes these milestone names. The milestones therefore use the existing `ai_events` table, whose primary key supports a deterministic UUIDv5 per clinic and event with `upsert(..., ignoreDuplicates: true)`. Retries resolve to the same event row. Available registration source/UTM are copied into payload; patient identifiers/content are not included.
- Added a local migration defining `clinic_ai_settings.ai_reception_enabled boolean not null default true`; existing clinics preserve their current enabled behavior. The clinic settings UI controls this field, and the clinic-scoped public patient chat rejects requests when it is false (including history reads).
- `ai_reception_enabled` is recorded only after the persisted state transitions from false to true. Disabling reception or updating unrelated settings does not emit it. No main-site chat or booking toggle was changed.
- Focused tests for the AI settings transition and patient chat enabled/disabled/default behavior passed; TypeScript validation passed. The migration remains local and was not applied to Production; no commit, push, or deployment was performed.
