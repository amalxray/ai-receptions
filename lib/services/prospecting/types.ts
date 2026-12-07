import type { OSMClinic } from './openstreetmap';

export type DiscoverySource = 'openstreetmap' | 'foursquare' | 'geoapify';
export type DiscoveryProspectStatus = 'new' | 'needs_enrichment';

export type ProspectClinic = Omit<OSMClinic, 'source'> & {
  source: DiscoverySource;
  status?: DiscoveryProspectStatus;
};
