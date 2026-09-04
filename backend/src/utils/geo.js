'use strict';

const EARTH_RADIUS_METERS = 6371008.8;

const toRadians = (degrees) => (degrees * Math.PI) / 180;

/**
 * Great-circle distance in metres (haversine). Accurate to well under a metre
 * at office-geofence scale, which is all the attendance check needs.
 */
function distanceInMeters(lat1, lon1, lat2, lon2) {
  const a1 = toRadians(Number(lat1));
  const a2 = toRadians(Number(lat2));
  const deltaLat = toRadians(Number(lat2) - Number(lat1));
  const deltaLon = toRadians(Number(lon2) - Number(lon1));

  const h =
    Math.sin(deltaLat / 2) ** 2 + Math.cos(a1) * Math.cos(a2) * Math.sin(deltaLon / 2) ** 2;

  return 2 * EARTH_RADIUS_METERS * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * Geofence test.
 *
 * The device's own error estimate (`accuracy`) is added to the allowed radius so
 * a legitimate employee with a weak GPS fix isn't rejected while standing
 * inside the building. That slack is capped twice:
 *
 *   1. An absolute ceiling, so a device claiming ±5km accuracy can't walk in.
 *   2. HALF the fence radius, so the slack can never dominate a tight fence.
 *
 * The second cap matters: on a 250m fence a flat 50m of slack is +20%, but on a
 * 50m fence it would be +100% — quietly doubling a radius someone deliberately
 * set tight. Proportional means a 50m fence stretches to at most 75m.
 */
function isWithinRadius({
  lat,
  lon,
  centerLat,
  centerLon,
  radiusMeters,
  accuracy = 0,
  maxAccuracySlack = 50,
}) {
  const distance = distanceInMeters(lat, lon, centerLat, centerLon);
  const radius = Number(radiusMeters);

  const slack = Math.min(Number(accuracy) || 0, maxAccuracySlack, radius * 0.5);

  return {
    distance,
    isWithin: distance <= radius + slack,
    // Returned so the caller can explain a near-miss rather than just refusing.
    allowedDistance: radius + slack,
    slackApplied: slack,
  };
}

function isValidCoordinate(lat, lon) {
  const latitude = Number(lat);
  const longitude = Number(lon);
  return (
    Number.isFinite(latitude) &&
    Number.isFinite(longitude) &&
    latitude >= -90 &&
    latitude <= 90 &&
    longitude >= -180 &&
    longitude <= 180
  );
}

module.exports = { distanceInMeters, isWithinRadius, isValidCoordinate, EARTH_RADIUS_METERS };
