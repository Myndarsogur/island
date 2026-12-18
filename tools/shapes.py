"""Island outlines for islandcomics.org, from Natural Earth (public domain, naturalearthdata.com).

    python3 -I tools/shapes.py <ne_10m_land.geojson> <ne_10m_minor_islands.geojson> [osm-dir] > data/shapes.json

Natural Earth's cartographers drew these coastlines; this script only picks each island's polygons,
projects them around the island's own centre, simplifies them and fits them in a box. Every island
gets its own scale, so small islands are as visible as big ones (proportions are not to scale).
Download: https://github.com/nvkelso/natural-earth-vector/tree/master/geojson

Where Natural Earth is too coarse (Achill, Aran, Bermuda, the Faroes), an Overpass export of OpenStreetMap
coastlines can be put in osm-dir as <id>.json (© OpenStreetMap contributors, ODbL); the query is
  [out:json];way["natural"="coastline"](<south>,<west>,<north>,<east>);out geom;
Small islands in spread-out groups are grown around their own centre (GROW), so they show at all.
"""
import json, math, sys
sys.setrecursionlimit(20000)

# id: (lon_min, lat_min, lon_max, lat_max) for the centre of each polygon that belongs to the island.
BOXES = {
    "greenland": [(-56, 59, -30, 75), (-73.5, 75, -30, 84), (-30, 68, -10, 84)],
    "iceland": [(-25, 63, -12.5, 67)],
    "faroe": [(-8, 61.3, -6, 62.5)],
    "shetland": [(-2.3, 59.45, -0.6, 60.95)],
    "orkney": [(-3.5, 58.65, -2.3, 59.42)],
    "achill": [(-10.35, 53.85, -9.85, 54.05)],
    "aran": [(-9.9, 53.0, -9.45, 53.17)],
    "azores": [(-31.5, 36.8, -24.8, 40)],
    "madeira": [(-17.4, 32.3, -16.2, 33.2)],
    "canary": [(-18.3, 27.5, -13.3, 29.5)],
    "bermuda": [(-65, 32.2, -64.6, 32.45)],
    "cabo-verde": [(-25.5, 14.7, -22.5, 17.3)],
    "sao-tome": [(6.3, -0.1, 7.6, 1.8)],
    "falklands": [(-61.6, -52.5, -57.5, -50.9)],
}

# Each island in these groups is scaled around its own centre; the group keeps its arrangement.
GROW = {"azores": 3.0, "cabo-verde": 2.3, "canary": 1.7, "madeira": 1.8, "sao-tome": 2.6}

def osm_rings(path):
    """Closed coastline rings from an Overpass 'out geom' export. Open chains (the mainland) are dropped."""
    ways = [e for e in json.load(open(path))["elements"] if e.get("type") == "way" and "geometry" in e]
    by_start = {}
    for w in ways:
        by_start.setdefault(w["nodes"][0], []).append(w)
    used, out = set(), []
    for w in ways:
        if w["id"] in used:
            continue
        used.add(w["id"])
        nodes, pts = list(w["nodes"]), [(g["lon"], g["lat"]) for g in w["geometry"]]
        while nodes[0] != nodes[-1]:
            nxt = next((n for n in by_start.get(nodes[-1], []) if n["id"] not in used), None)
            if not nxt:
                break
            used.add(nxt["id"])
            nodes += nxt["nodes"][1:]
            pts += [(g["lon"], g["lat"]) for g in nxt["geometry"]][1:]
        if nodes[0] == nodes[-1] and len(pts) > 3:
            out.append(pts)
    return out

def grow(r, f):
    cx = sum(p[0] for p in r) / len(r); cy = sum(p[1] for p in r) / len(r)
    return [(cx + (x - cx) * f, cy + (y - cy) * f) for x, y in r]

def rings(geom):
    if geom["type"] == "Polygon":
        yield geom["coordinates"][0]
    elif geom["type"] == "MultiPolygon":
        for p in geom["coordinates"]:
            yield p[0]

def centre(r):
    xs = [p[0] for p in r]; ys = [p[1] for p in r]
    return (min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2

def ortho(lon, lat, lon0, lat0):
    l, p, l0, p0 = map(math.radians, (lon, lat, lon0, lat0))
    x = math.cos(p) * math.sin(l - l0)
    y = math.cos(p0) * math.sin(p) - math.sin(p0) * math.cos(p) * math.cos(l - l0)
    return x, -y

def area(r):
    return abs(sum(r[i][0] * r[i - 1][1] - r[i - 1][0] * r[i][1] for i in range(len(r)))) / 2

def dp(pts, eps):
    if len(pts) < 3:
        return pts
    (x1, y1), (x2, y2) = pts[0], pts[-1]
    dx, dy = x2 - x1, y2 - y1
    n = math.hypot(dx, dy) or 1e-12
    i, dmax = 0, -1
    for k in range(1, len(pts) - 1):
        d = abs(dy * pts[k][0] - dx * pts[k][1] + x2 * y1 - y2 * x1) / n
        if d > dmax:
            i, dmax = k, d
    if dmax <= eps:
        return [pts[0], pts[-1]]
    return dp(pts[: i + 1], eps)[:-1] + dp(pts[i:], eps)

def simplify_ring(r, eps):
    # Split a closed ring at its farthest point so both halves keep their shape.
    far = max(range(len(r)), key=lambda k: (r[k][0] - r[0][0]) ** 2 + (r[k][1] - r[0][1]) ** 2)
    out = dp(r[: far + 1], eps)[:-1] + dp(r[far:], eps)
    return out if len(out) >= 4 else None

def main(land, minor, osm=None):
    import os
    feats = json.load(open(land))["features"] + json.load(open(minor))["features"]
    allrings = [r for f in feats for r in rings(f["geometry"])]
    shapes = {}
    for iid, boxes in BOXES.items():
        src = os.path.join(osm, iid + ".json") if osm else None
        pool = osm_rings(src) if src and os.path.exists(src) else allrings
        mine = [r for r in pool if any(b[0] <= centre(r)[0] <= b[2] and b[1] <= centre(r)[1] <= b[3] for b in boxes)]
        if not mine:
            raise SystemExit(f"{iid}: no polygons found")
        xs = [p[0] for r in mine for p in r]; ys = [p[1] for r in mine for p in r]
        lon0, lat0 = (min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2
        proj = [[ortho(lon, lat, lon0, lat0) for lon, lat in r] for r in mine]
        if iid in GROW:
            proj = [grow(r, GROW[iid]) for r in proj]
        px = [p[0] for r in proj for p in r]; py = [p[1] for r in proj for p in r]
        w, h = max(px) - min(px), max(py) - min(py)
        s = 1000 / max(w, h)
        norm = [[((x - min(px)) * s, (y - min(py)) * s) for x, y in r] for r in proj]
        biggest = max(area(r) for r in norm)
        keep = []
        for r in norm:
            if area(r) < biggest * 0.0015 and area(r) < 40:
                continue
            sr = simplify_ring(r, 2.2)
            if sr:
                keep.append(sr)
        W, H = w * s, h * s
        pad = 30
        d = " ".join("M" + " ".join(f"{x + pad:.0f} {y + pad:.0f}" for x, y in r) + "Z" for r in keep)
        shapes[iid] = {"viewBox": f"0 0 {W + 2 * pad:.0f} {H + 2 * pad:.0f}", "d": d,
                       "rings": len(keep), "centre": [round(lon0, 3), round(lat0, 3)]}
        print(f"{iid}: {len(mine)} polygons ({'OSM' if pool is not allrings else 'NE'}), {len(keep)} kept, {len(d)} chars", file=sys.stderr)
    json.dump(shapes, sys.stdout, ensure_ascii=False, separators=(",", ":"))
    print()

if __name__ == "__main__":
    main(*sys.argv[1:4])
