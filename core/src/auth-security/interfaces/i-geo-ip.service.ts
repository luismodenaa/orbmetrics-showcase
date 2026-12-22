export interface GeoIpResult {
  country?: string;
  region?: string;
  city?: string;
}

export interface IGeoIpService {
  lookup(ip: string): GeoIpResult;
}
