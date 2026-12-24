# Automated article generation

The admin Articles page (`/admin/articles/schedule`) can schedule platform article drafts by topic, category, English slug, and local date/time, then cancel or reschedule pending/failed runs. The API stores timestamps as `timestamptz`; the scheduler converts browser-local time to UTC.

Vercel invokes `/api/cron/generate-articles` hourly. The endpoint requires `Authorization: Bearer <CRON_SECRET>` and `GROQ_API_KEY`; it only uses Groq (no paid-provider fallback), claims due schedules without double-processing them, and saves successful output to `platform_articles` with `status = 'pending_review'`, `published_at = NULL`, and no featured image. Generated content must contain 800-1200 words, 4-6 sections plus an FAQ, and the dental-care disclaimer. Invalid output marks the schedule failed; it is not published.

After generation, the owner receives an in-app notification and an email through the configured email provider. The bell shows the latest five unread in-app notifications; the inbox lists up to 50. Failed email notifications are recorded and retried on later cron runs. Configure `EMAIL_PROVIDER=resend`, `RESEND_API_KEY`, and `EMAIL_FROM` for email delivery; a `noop` provider is treated as an email notification failure. Groq free-tier access may have provider-defined rate and usage limits.

Before deploying, review and apply `db/migrations/20261208_platform_article_ai_workflow.sql`, `db/migrations/20261208_article_generation_schedule.sql`, and `db/migrations/20261208_platform_notifications.sql` through the approved database release procedure. Migrations are not applied by this change.
