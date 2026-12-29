export type Clinic = {
  id: string;
  slug: string;
  name: string;
  settings: Record<string, unknown>;
  activity_type?: 'clinic' | 'imaging_center' | 'dental_lab';
  enabled_activities?: Array<'clinic' | 'imaging_center' | 'dental_lab'>;
  created_at: string;
};
