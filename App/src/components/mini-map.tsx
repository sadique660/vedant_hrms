import React from 'react';
import { View, Image, StyleSheet, ActivityIndicator } from 'react-native';
import { Text } from '@/components/ui/text';
import { Ionicons } from '@expo/vector-icons';

import { colors, radius, spacing, fonts, shadow } from '@/lib/theme';

/**
 * A real map, drawn from raster tiles.
 *
 * Deliberately not react-native-maps or expo-maps: both render through Google
 * Maps on Android, which needs an API key provisioned in the console, and
 * without one they show a blank grey rectangle rather than failing loudly.
 * Tiles are plain images, so this needs no native module, no key, and no
 * rebuild - it works on the app as already installed.
 *
 * Not openstreetmap.org either. Their tile servers are a donated resource with
 * a usage policy that excludes app traffic, and they enforce it: the tiles came
 * back as a picture reading "Access blocked - app is not following the tile
 * usage policy". Carto's basemap CDN is built to be consumed this way.
 *
 * Set EXPO_PUBLIC_MAP_TILE_URL to move to a provider you hold a licence with -
 * MapTiler, Mapbox, your own server - using {z}/{x}/{y} placeholders. Doing
 * that before this reaches real employees is the correct end state; a free
 * public basemap is fine for building against, not for a product.
 */

const TILE_SIZE = 256;

const TILE_TEMPLATE =
  process.env.EXPO_PUBLIC_MAP_TILE_URL ??
  'https://basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}.png';

const TILE_ATTRIBUTION = process.env.EXPO_PUBLIC_MAP_ATTRIBUTION ?? '© OpenStreetMap, © CARTO';

const TILE_URL = (z: number, x: number, y: number) =>
  TILE_TEMPLATE.replace('{z}', String(z)).replace('{x}', String(x)).replace('{y}', String(y));

/** Identifies the client, which several tile providers require. */
const TILE_HEADERS = { 'User-Agent': 'VedantHR-Mobile/1.0 (HRMS attendance)' };

/* --- Web Mercator ---------------------------------------------------------- */

const lonToTileX = (lon: number, z: number) => ((lon + 180) / 360) * 2 ** z;

const latToTileY = (lat: number, z: number) => {
  const r = (lat * Math.PI) / 180;
  return ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * 2 ** z;
};

/** Ground resolution shrinks with latitude, which is what scales the geofence. */
const metresPerPixel = (lat: number, z: number) =>
  (156543.03392 * Math.cos((lat * Math.PI) / 180)) / 2 ** z;

export interface MiniMapProps {
  latitude: number;
  longitude: number;
  accuracy?: number | null;
  office?: {
    name: string;
    latitude: number;
    longitude: number;
    radiusMeters: number;
  } | null;
  inside?: boolean;
  height?: number;
  loading?: boolean;
}

export function MiniMap({
  latitude,
  longitude,
  accuracy,
  office,
  inside,
  height = 210,
  loading = false,
}: MiniMapProps) {
  const [width, setWidth] = React.useState(0);

  /**
   * Zoom is chosen to frame what matters: close to the office, both pins and
   * the whole geofence fit; far away, the office is off-map and there is
   * nothing to be gained from zooming out to a continent, so the view stays on
   * the employee at street level.
   */
  const zoom = React.useMemo(() => {
    if (!office || !width) return 16;

    const metres = haversine(latitude, longitude, office.latitude, office.longitude);
    const needed = Math.max(metres * 2.6, office.radiusMeters * 2.6, 120);

    for (let z = 18; z >= 12; z -= 1) {
      const span = metresPerPixel(latitude, z) * Math.min(width, height);
      if (span >= needed) return z;
    }
    return 12;
  }, [latitude, longitude, office, width, height]);

  if (!width) {
    return <View style={[styles.frame, { height }]} onLayout={(e) => setWidth(e.nativeEvent.layout.width)} />;
  }

  const mpp = metresPerPixel(latitude, zoom);

  // World pixel coordinates, so everything can be positioned relative to centre.
  const centreX = lonToTileX(longitude, zoom) * TILE_SIZE;
  const centreY = latToTileY(latitude, zoom) * TILE_SIZE;

  const toScreen = (lat: number, lon: number) => ({
    x: lonToTileX(lon, zoom) * TILE_SIZE - centreX + width / 2,
    y: latToTileY(lat, zoom) * TILE_SIZE - centreY + height / 2,
  });

  // Every tile that touches the viewport.
  const firstTileX = Math.floor((centreX - width / 2) / TILE_SIZE);
  const lastTileX = Math.floor((centreX + width / 2) / TILE_SIZE);
  const firstTileY = Math.floor((centreY - height / 2) / TILE_SIZE);
  const lastTileY = Math.floor((centreY + height / 2) / TILE_SIZE);

  const tiles: { key: string; uri: string; left: number; top: number }[] = [];
  const max = 2 ** zoom;
  for (let tx = firstTileX; tx <= lastTileX; tx += 1) {
    for (let ty = firstTileY; ty <= lastTileY; ty += 1) {
      // Wrap horizontally at the date line; clamp vertically past the poles.
      const wrappedX = ((tx % max) + max) % max;
      if (ty < 0 || ty >= max) continue;
      tiles.push({
        key: `${zoom}/${tx}/${ty}`,
        uri: TILE_URL(zoom, wrappedX, ty),
        left: tx * TILE_SIZE - centreX + width / 2,
        top: ty * TILE_SIZE - centreY + height / 2,
      });
    }
  }

  const officePoint = office ? toScreen(office.latitude, office.longitude) : null;
  const fenceRadius = office ? office.radiusMeters / mpp : 0;
  const accuracyRadius = accuracy ? Math.max(accuracy / mpp, 8) : 0;

  const officeOnScreen =
    officePoint !== null &&
    officePoint.x > -40 &&
    officePoint.x < width + 40 &&
    officePoint.y > -40 &&
    officePoint.y < height + 40;

  const tone = inside ? colors.good : colors.critical;

  return (
    <View style={[styles.frame, { height }]}>
      {tiles.map((tile) => (
        <Image
          key={tile.key}
          source={{ uri: tile.uri, headers: TILE_HEADERS }}
          style={[styles.tile, { left: tile.left, top: tile.top }]}
        />
      ))}

      {/* Geofence, drawn at true scale for this zoom */}
      {officePoint && fenceRadius > 4 ? (
        <View
          pointerEvents="none"
          style={[
            styles.fence,
            {
              left: officePoint.x - fenceRadius,
              top: officePoint.y - fenceRadius,
              width: fenceRadius * 2,
              height: fenceRadius * 2,
              borderRadius: fenceRadius,
              borderColor: tone,
              backgroundColor: inside ? 'rgba(22,163,74,0.14)' : 'rgba(220,38,38,0.10)',
            },
          ]}
        />
      ) : null}

      {/* Office */}
      {officeOnScreen && officePoint ? (
        <View pointerEvents="none" style={[styles.officePin, { left: officePoint.x - 13, top: officePoint.y - 13 }]}>
          <Ionicons name="business" size={13} color="#FFFFFF" />
        </View>
      ) : null}

      {/* GPS accuracy halo, then the employee */}
      {accuracyRadius > 0 ? (
        <View
          pointerEvents="none"
          style={[
            styles.accuracy,
            {
              left: width / 2 - accuracyRadius,
              top: height / 2 - accuracyRadius,
              width: accuracyRadius * 2,
              height: accuracyRadius * 2,
              borderRadius: accuracyRadius,
            },
          ]}
        />
      ) : null}

      <View pointerEvents="none" style={[styles.mePin, { left: width / 2 - 11, top: height / 2 - 11 }]}>
        <View style={styles.meDot} />
      </View>

      {loading ? (
        <View style={styles.loading}>
          <ActivityIndicator color={colors.brandStrong} />
        </View>
      ) : null}

      {/* Attribution is a condition of using these tiles, not decoration. */}
      <Text style={styles.attribution}>{TILE_ATTRIBUTION}</Text>

      {office && !officeOnScreen ? (
        <View style={styles.offscreen}>
          <Ionicons name="business-outline" size={11} color={colors.ink2} />
          <Text style={styles.offscreenText} numberOfLines={1}>
            {office.name} is outside this view
          </Text>
        </View>
      ) : null}
    </View>
  );
}

function haversine(aLat: number, aLon: number, bLat: number, bLon: number) {
  const R = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(bLat - aLat);
  const dLon = toRad(bLon - aLon);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.sin(dLon / 2) ** 2 * Math.cos(toRad(aLat)) * Math.cos(toRad(bLat));
  return 2 * R * Math.asin(Math.sqrt(h));
}

const styles = StyleSheet.create({
  frame: {
    width: '100%',
    borderRadius: radius.lg,
    overflow: 'hidden',
    backgroundColor: colors.surface3,
    borderWidth: 1,
    borderColor: colors.line,
    ...shadow.card,
  },
  tile: { position: 'absolute', width: TILE_SIZE, height: TILE_SIZE },
  fence: { position: 'absolute', borderWidth: 2 },
  officePin: {
    position: 'absolute',
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: colors.brandDeep,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: '#FFFFFF',
  },
  accuracy: {
    position: 'absolute',
    backgroundColor: 'rgba(37,99,235,0.16)',
    borderWidth: 1,
    borderColor: 'rgba(37,99,235,0.35)',
  },
  mePin: {
    position: 'absolute',
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    ...shadow.raised,
  },
  meDot: { width: 12, height: 12, borderRadius: 6, backgroundColor: colors.brand },
  loading: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.6)',
  },
  attribution: {
    position: 'absolute',
    right: 6,
    bottom: 4,
    fontSize: 9.5,
    fontFamily: fonts.medium,
    color: colors.ink2,
    backgroundColor: 'rgba(255,255,255,0.75)',
    paddingHorizontal: 4,
    borderRadius: 3,
    overflow: 'hidden',
  },
  offscreen: {
    position: 'absolute',
    left: spacing.sm,
    top: spacing.sm,
    right: spacing.sm,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(255,255,255,0.9)',
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: radius.sm,
  },
  offscreenText: { flex: 1, fontSize: 9.5, fontFamily: fonts.semibold, color: colors.ink2 },
});
