import { Injectable } from "@nestjs/common";
import * as geoip from "geoip-lite";
import type { GeoIpResult, IGeoIpService } from "./interfaces/i-geo-ip.service";

// RFC 1918 + loopback + link-local — not routable, no geolocation available
const PRIVATE_IP_PATTERNS = [
  /^127\./,
  /^10\./,
  /^192\.168\./,
  /^172\.(1[6-9]|2\d|3[01])\./,
  /^169\.254\./,
  /^::1$/,
  /^fc00:/,
  /^fe80:/,
];

function isPrivateIp(ip: string): boolean {
  return PRIVATE_IP_PATTERNS.some((pattern) => pattern.test(ip));
}

@Injectable()
export class GeoIpService implements IGeoIpService {
  lookup(ip: string): GeoIpResult {
    if (!ip || isPrivateIp(ip)) {
      return {};
    }

    const geo = geoip.lookup(ip);
    if (!geo) {
      return {};
    }

    return {
      country: geo.country || undefined,
      region: geo.region || undefined,
      city: geo.city || undefined,
    };
  }
}
