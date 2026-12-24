import { ACTIVITY_TYPE_LABELS_AR } from '@/lib/services/activityTypes';
import {
  getEligibleCenters,
  getEligibleClinics,
  type EligibleCenter,
  type EligibleClinic,
} from '@/lib/services/activityPublicSpace';
import {
  getDiscoveryEntries,
  type DiscoveryResult,
  type DiscoveryEntry,
  type DiscoverySearchParams,
} from '@/lib/services/doctorPublicProfile';

export type DiscoverCenterEntry = EligibleCenter & { kind: 'center' };
export type DiscoverClinicEntry = EligibleClinic & { kind: 'clinic' };

export type DiscoverEntries = {
  doctors: DiscoveryEntry[];
  clinics: DiscoverClinicEntry[];
  centers: DiscoverCenterEntry[];
  doctorPagination: Omit<DiscoveryResult, 'entries'>;
};

function includesText(value: string | null | undefined, query: string): boolean {
  return value?.toLocaleLowerCase().includes(query.toLocaleLowerCase()) ?? false;
}

export async function getDiscoverEntries(
  params: DiscoverySearchParams = {}
): Promise<DiscoverEntries> {
  const [doctors, eligibleClinics, eligibleCenters] = await Promise.all([
    getDiscoveryEntries(params),
    getEligibleClinics(),
    getEligibleCenters(),
  ]);
  const query = params.q?.trim();
  const specialty = params.specialty?.trim();
  const city = params.city?.trim();

  const matchesSpace = (space: EligibleCenter | EligibleClinic) => {
    if (query && !includesText(space.name, query)) return false;
    if (
      specialty &&
      !includesText(space.description, specialty) &&
      !includesText(space.activityType, specialty) &&
      !includesText(ACTIVITY_TYPE_LABELS_AR[space.activityType], specialty)
    ) {
      return false;
    }
    if (
      city &&
      !includesText(space.city, city) &&
      !includesText(space.area, city)
    ) {
      return false;
    }
    return true;
  };
  const clinics = eligibleClinics.filter(matchesSpace)
    .map((clinic) => ({ ...clinic, kind: 'clinic' as const }));
  const centers = eligibleCenters.filter(matchesSpace)
    .map((center) => ({ ...center, kind: 'center' as const }));

  const { entries, ...doctorPagination } = doctors;
  return { doctors: entries, clinics, centers, doctorPagination };
}
