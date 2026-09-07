"use client";

import * as React from "react";

/**
 * A slippy map drawn from raster tiles, with a field employee's trail on it.
 *
 * Deliberately not a mapping library. Leaflet or MapLibre would each add
 * hundreds of kilobytes and a second render tree for what this needs to do:
 * show tiles, a line, and a marker, none of it interactive beyond panning the
 * view to fit. The Web Mercator maths below is the whole of what a library
 * would have been used for.
 *
 * Every tile provider requires an API key and enforces it — openstreetmap.org
 * serves an "access blocked" image to app traffic, and Carto stamps
 * "API KEY REQUIRED" across unkeyed tiles. Set NEXT_PUBLIC_MAP_TILE_URL to a
 * provider you hold a licence with. Without one the map still works, it is just
 * watermarked, and the trail on top of it is drawn from real coordinates either
 * way.
 */

const TILE_TEMPLATE =
  process.env.NEXT_PUBLIC_MAP_TILE_URL ??
  "https://basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}.png";

const ATTRIBUTION = process.env.NEXT_PUBLIC_MAP_ATTRIBUTION ?? "© OpenStreetMap, © CARTO";

const TILE_SIZE = 256;

const lonToTileX = (lon: number, z: number) => ((lon + 180) / 360) * 2 ** z;

const latToTileY = (lat: number, z: number) => {
  const rad = (lat * Math.PI) / 180;
  return ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * 2 ** z;
};

const metresPerPixel = (lat: number, z: number) =>
  (156543.03392 * Math.cos((lat * Math.PI) / 180)) / 2 ** z;

const tileUrl = (z: number, x: number, y: number) =>
  TILE_TEMPLATE.replace("{z}", String(z)).replace("{x}", String(x)).replace("{y}", String(y));

export interface TrailPoint {
  latitude: number;
  longitude: number;
  accuracy?: number | null;
  recordedAt: string;
}

export function TrailMap({
  points,
  live,
  office,
  height = 380,
}: {
  points: TrailPoint[];
  live?: TrailPoint | null;
  office?: { name: string; latitude: number | null; longitude: number | null } | null;
  height?: number;
}) {
  const ref = React.useRef<HTMLDivElement>(null);
  const [width, setWidth] = React.useState(720);

  React.useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(el);
    setWidth(el.getBoundingClientRect().width);
    return () => observer.disconnect();
  }, []);

  const plotted = React.useMemo(() => {
    const all = [...points];
    if (live) all.push(live);
    return all;
  }, [points, live]);

  const view = React.useMemo(() => {
    if (plotted.length === 0) return null;

    const lats = plotted.map((p) => p.latitude);
    const lons = plotted.map((p) => p.longitude);
    const centreLat = (Math.min(...lats) + Math.max(...lats)) / 2;
    const centreLon = (Math.min(...lons) + Math.max(...lons)) / 2;

    /*
     * Pick the closest zoom that still contains every point, with a margin so
     * the outermost marker is not clipped by the frame. Capped at 17: a single
     * stationary point should not zoom to a rooftop, where the map says less
     * than the street around it would.
     */
    const spanLat = Math.max(...lats) - Math.min(...lats);
    const spanLon = Math.max(...lons) - Math.min(...lons);

    let zoom = 17;
    for (let z = 17; z >= 3; z -= 1) {
      const pxLon = (spanLon / 360) * 2 ** z * TILE_SIZE;
      const pxLat = Math.abs(latToTileY(Math.min(...lats), z) - latToTileY(Math.max(...lats), z)) * TILE_SIZE;
      if (pxLon < width * 0.8 && pxLat < height * 0.8) {
        zoom = z;
        break;
      }
    }

    const centreX = lonToTileX(centreLon, zoom) * TILE_SIZE;
    const centreY = latToTileY(centreLat, zoom) * TILE_SIZE;

    const project = (lat: number, lon: number) => ({
      x: lonToTileX(lon, zoom) * TILE_SIZE - centreX + width / 2,
      y: latToTileY(lat, zoom) * TILE_SIZE - centreY + height / 2,
    });

    const tiles: { key: string; url: string; left: number; top: number }[] = [];
    const firstX = Math.floor((centreX - width / 2) / TILE_SIZE);
    const lastX = Math.floor((centreX + width / 2) / TILE_SIZE);
    const firstY = Math.floor((centreY - height / 2) / TILE_SIZE);
    const lastY = Math.floor((centreY + height / 2) / TILE_SIZE);
    const max = 2 ** zoom;

    for (let tx = firstX; tx <= lastX; tx += 1) {
      for (let ty = firstY; ty <= lastY; ty += 1) {
        if (ty < 0 || ty >= max) continue;
        const wrapped = ((tx % max) + max) % max;
        tiles.push({
          key: `${zoom}/${tx}/${ty}`,
          url: tileUrl(zoom, wrapped, ty),
          left: tx * TILE_SIZE - centreX + width / 2,
          top: ty * TILE_SIZE - centreY + height / 2,
        });
      }
    }

    return { zoom, project, tiles, mpp: metresPerPixel(centreLat, zoom) };
  }, [plotted, width, height]);

  if (!view) {
    return (
      <div
        ref={ref}
        style={{ height }}
        className="flex items-center justify-center rounded-card border border-line bg-surface-3 text-xs text-ink-muted"
      >
        No positions recorded for this day.
      </div>
    );
  }

  const path = points
    .map((p, i) => {
      const { x, y } = view.project(p.latitude, p.longitude);
      return `${i === 0 ? "M" : "L"}${x.toFixed(1)} ${y.toFixed(1)}`;
    })
    .join(" ");

  const livePoint = live ? view.project(live.latitude, live.longitude) : null;
  const liveRadius = live?.accuracy ? Math.max(6, live.accuracy / view.mpp) : 0;

  const officePoint =
    office && office.latitude !== null && office.longitude !== null
      ? view.project(office.latitude, office.longitude)
      : null;

  const start = points.length > 1 ? view.project(points[0].latitude, points[0].longitude) : null;

  return (
    <div
      ref={ref}
      style={{ height }}
      className="relative overflow-hidden rounded-card border border-line bg-surface-3"
    >
      {view.tiles.map((t) => (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          key={t.key}
          src={t.url}
          alt=""
          width={TILE_SIZE}
          height={TILE_SIZE}
          loading="lazy"
          className="pointer-events-none absolute select-none"
          style={{ left: t.left, top: t.top }}
        />
      ))}

      <svg className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden>
        {/* Accuracy halo, drawn at true scale for this zoom. */}
        {livePoint && liveRadius > 0 ? (
          <circle
            cx={livePoint.x}
            cy={livePoint.y}
            r={liveRadius}
            className="fill-brand/15 stroke-brand/40"
            strokeWidth={1}
          />
        ) : null}

        {path ? (
          <>
            <path d={path} fill="none" stroke="#FFFFFF" strokeWidth={5} strokeLinejoin="round" strokeLinecap="round" opacity={0.85} />
            <path d={path} fill="none" stroke="#2563EB" strokeWidth={2.5} strokeLinejoin="round" strokeLinecap="round" />
          </>
        ) : null}

        {/* Every recorded position, so gaps in the trail are visible as gaps. */}
        {points.map((p) => {
          const { x, y } = view.project(p.latitude, p.longitude);
          return <circle key={p.recordedAt} cx={x} cy={y} r={2.5} fill="#1D4ED8" opacity={0.55} />;
        })}

        {start ? (
          <circle cx={start.x} cy={start.y} r={5} fill="#FFFFFF" stroke="#15803D" strokeWidth={2.5} />
        ) : null}

        {officePoint ? (
          <g transform={`translate(${officePoint.x} ${officePoint.y})`}>
            <rect x={-5} y={-5} width={10} height={10} rx={2} fill="#FFFFFF" stroke="#6B7A90" strokeWidth={2} />
          </g>
        ) : null}

        {livePoint ? (
          <>
            <circle cx={livePoint.x} cy={livePoint.y} r={9} fill="#FFFFFF" />
            <circle cx={livePoint.x} cy={livePoint.y} r={6} fill="#DC2626" />
          </>
        ) : null}
      </svg>

      <p className="absolute bottom-1 right-2 rounded bg-surface/75 px-1.5 py-0.5 text-[9px] text-ink-muted">
        {ATTRIBUTION}
      </p>
    </div>
  );
}
