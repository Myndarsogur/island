"""Island outlines for islandcomics.org, from Natural Earth (public domain, naturalearthdata.com).

    python3 -I tools/shapes.py <ne_10m_land.geojson> <ne_10m_minor_islands.geojson> [osm-dir] > data/shapes.json
    python3 -I tools/shapes.py --sundur data/shapes.json [id …]   (only moves islands apart, see SEPARATE, in place;
                                                                   with ids, only those islands)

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

# Growing can make neighbours touch or overlap: in the Azores, Faial disappeared into Pico and Corvo ran into Flores
# (Marco Fraga da Silva, who was born on Faial, 29 Dec 2026). In Cabo Verde São Vicente ran into Santo Antão, Santa
# Luzia and Raso into São Vicente and São Nicolau, Brava into Fogo and Maio into Santiago (fixed the same day).
# On 30 Dec 2026 the owner found more groups too tight („margar þeirra eru alltof þéttar“): in the Canaries La
# Graciosa lay on Lanzarote, Lobos on Fuerteventura and Lanzarote on Fuerteventura; in Bermuda two islets at the east
# end overlapped; in the Faroes, Shetland and Achill the sounds were under a pixel wide, so the islands ran together.
# In these groups two islands that are too close move apart, along the line between their centres, until at least
# this much sea lies between them (in units of the 1000-wide box). The group keeps its arrangement; distances were
# never to scale.
SEPARATE = {"azores": 12, "cabo-verde": 12, "canary": 12, "bermuda": 12, "faroe": 12, "shetland": 12, "achill": 12}
PAD = 30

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

def centroid(r):
    a = cx = cy = 0.0
    for i in range(len(r)):
        (x0, y0), (x1, y1) = r[i - 1], r[i]
        c = x0 * y1 - x1 * y0
        a += c; cx += (x0 + x1) * c; cy += (y0 + y1) * c
    if abs(a) < 1e-9:
        return sum(p[0] for p in r) / len(r), sum(p[1] for p in r) / len(r)
    return cx / (3 * a), cy / (3 * a)

def inside(p, r):
    x, y, c = p[0], p[1], False
    for i in range(len(r)):
        (x1, y1), (x2, y2) = r[i - 1], r[i]
        if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1) + x1:
            c = not c
    return c

def seg_dist(p, a, b):
    dx, dy = b[0] - a[0], b[1] - a[1]
    n = dx * dx + dy * dy
    t = 0 if n == 0 else max(0, min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / n))
    return math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy)

def crosses(a, b, c, d):
    o = lambda p, q, r: (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0])
    return (o(a, b, c) > 0) != (o(a, b, d) > 0) and (o(c, d, a) > 0) != (o(c, d, b) > 0)

def sea(r1, r2):
    """How much sea lies between two outlines; -1 if they touch or overlap."""
    if inside(r1[0], r2) or inside(r2[0], r1):
        return -1
    if any(crosses(r1[i - 1], r1[i], r2[j - 1], r2[j]) for i in range(len(r1)) for j in range(len(r2))):
        return -1
    return min(min(seg_dist(p, r2[j - 1], r2[j]) for p in r1 for j in range(len(r2))),
               min(seg_dist(p, r1[j - 1], r1[j]) for p in r2 for j in range(len(r1))))

def distinct(rs):
    """The same ring once: Natural Earth has some Falkland islets both in land and in minor islands."""
    seen, out = set(), []
    for r in rs:
        key = tuple((round(x), round(y)) for x, y in r)
        if key not in seen:
            seen.add(key)
            out.append(r)
    return out

def separate(rs, gap, step=1.0, rounds=600):
    rs = [list(r) for r in rs]
    size = [area(r) for r in rs]
    for _ in range(rounds):
        moved = False
        for i in range(len(rs)):
            for j in range(i + 1, len(rs)):
                if sea(rs[i], rs[j]) >= gap:
                    continue
                # Both give way, the smaller island more (in proportion to the other's size), so a big
                # neighbour cannot push a small one out of its place in the group.
                (ix, iy), (jx, jy) = centroid(rs[i]), centroid(rs[j])
                n = math.hypot(ix - jx, iy - jy) or 1
                ux, uy = (ix - jx) / n, (iy - jy) / n
                wi, wj = size[j] / (size[i] + size[j]), size[i] / (size[i] + size[j])
                rs[i] = [(x + ux * step * wi, y + uy * step * wi) for x, y in rs[i]]
                rs[j] = [(x - ux * step * wj, y - uy * step * wj) for x, y in rs[j]]
                moved = True
        if not moved:
            return rs
    raise SystemExit("separate: islands still too close after %d rounds" % rounds)

def boxed(rs):
    """Outlines moved so the box starts at 0, with its width and height."""
    x0 = min(p[0] for r in rs for p in r); y0 = min(p[1] for r in rs for p in r)
    rs = [[(x - x0, y - y0) for x, y in r] for r in rs]
    return rs, max(p[0] for r in rs for p in r), max(p[1] for r in rs for p in r)

def path(rs):
    return " ".join("M" + " ".join(f"{x + PAD:.0f} {y + PAD:.0f}" for x, y in r) + "Z" for r in rs)

def sundur(fname, ids=()):
    """Apply SEPARATE (and drop repeated rings) in an existing shapes.json, so it need not be built again from the
    map data. With ids, only those islands are touched."""
    text = open(fname, encoding="utf-8").read()
    shapes = json.loads(text)
    for iid in ids or shapes:
        s = shapes[iid]
        rs = []
        for part in s["d"].split("Z"):
            n = [float(v) for v in part.replace("M", " ").split()]
            if n:
                rs.append([(x - PAD, y - PAD) for x, y in zip(n[0::2], n[1::2])])
        once = distinct(rs)
        if iid not in SEPARATE and len(once) == len(rs):
            continue
        gap = SEPARATE.get(iid)
        rs, W, H = boxed(separate(once, gap) if gap else once)
        s["d"] = path(rs)
        s["viewBox"] = f"0 0 {W + 2 * PAD:.0f} {H + 2 * PAD:.0f}"
        s["rings"] = len(rs)
        print(f"{iid}: {len(rs)} islands" + (f" at least {gap} apart" if gap else "") + f", viewBox {s['viewBox']}", file=sys.stderr)
    with open(fname, "w", encoding="utf-8") as f:
        f.write(json.dumps(shapes, ensure_ascii=False, separators=(",", ":")) + "\n")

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
        keep = distinct(keep)
        W, H = w * s, h * s
        if iid in SEPARATE:
            keep, W, H = boxed(separate(keep, SEPARATE[iid]))
        d = path(keep)
        shapes[iid] = {"viewBox": f"0 0 {W + 2 * PAD:.0f} {H + 2 * PAD:.0f}", "d": d,
                       "rings": len(keep), "centre": [round(lon0, 3), round(lat0, 3)]}
        print(f"{iid}: {len(mine)} polygons ({'OSM' if pool is not allrings else 'NE'}), {len(keep)} kept, {len(d)} chars", file=sys.stderr)
    json.dump(shapes, sys.stdout, ensure_ascii=False, separators=(",", ":"))
    print()

if __name__ == "__main__":
    if sys.argv[1:2] == ["--sundur"]:
        sundur(sys.argv[2], sys.argv[3:])
    else:
        main(*sys.argv[1:4])
