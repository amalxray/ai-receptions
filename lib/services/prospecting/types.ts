import type { OSMClinic } from './openstreetmap';

export type DiscoverySource = 'openstreetmap' | 'foursquare' | 'geoapify';
export type DiscoveryProspectStatus = 'new' | 'needs_enrichment' | 'rejected';
export type AcceptedProspectStatus = Exclude<DiscoveryProspectStatus, 'rejected'>;

export type ProspectClinic = Omit<OSMClinic, 'source' | 'status'> & {
  source: DiscoverySource;
  status?: DiscoveryProspectStatus;
};

export type AcceptedProspectClinic = Omit<ProspectClinic, 'status'> & {
  status: AcceptedProspectStatus;
};
