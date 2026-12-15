-- Align provider caps with the approved public package definitions.
begin;

update public.billing_plans
   set limits = jsonb_set(coalesce(limits, '{}'::jsonb), '{providers}', '2'::jsonb, true),
       updated_at = now()
 where plan_id in ('advanced', 'advanced_yearly');

update public.billing_plans
   set limits = jsonb_set(coalesce(limits, '{}'::jsonb), '{providers}', 'null'::jsonb, true),
       updated_at = now()
 where plan_id in ('center', 'center_yearly');

commit;
