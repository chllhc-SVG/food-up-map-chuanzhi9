"""Rebuild the two offline reference layers from pinned Geofabrik PBFs. See docs/roads-sources.md."""
import argparse
from collections import defaultdict
import hashlib
import json
from pathlib import Path

from pyogrio.raw import read
from shapely import MultiLineString, box, from_wkb, get_parts, intersection, intersects, line_merge


ROOT = Path(__file__).resolve().parents[1]
# Longitude first. Coordinates are WGS84, as in the source extracts.
SOURCES = {
    "fuzhou": ("fujian-261101.osm.pbf", "ef97b7d2050677a8f8c717a0d75d968b715ebe86947402ac7834829d2d1eac24",
               (119.15, 25.86, 119.46, 26.20)),
    "wuhan": ("hubei-261101.osm.pbf", "cd99fcdfec2ef2ccd09bb465144702ba5067cad0db7a9942fb0c7a8d8c995c7c",
              (114.07, 30.31, 114.54, 30.76)),
}
TOLERANCE = 0.00008


def extract(path, sha256, bounds):
    if hashlib.sha256(path.read_bytes()).hexdigest() != sha256:
        raise ValueError(f"Source checksum mismatch: {path.name}")
    meta, _, wkb, columns = read(path, layer="lines", columns=["name", "highway"],
                                 where="highway IN ('motorway','trunk','primary','secondary')")
    if meta["crs"] != "EPSG:4326" or list(meta["fields"]) != ["name", "highway"]:
        raise ValueError(f"Unexpected source layout: {path.name}")
    extent = box(*bounds)
    ways = from_wkb(wkb)
    keep = intersects(ways, extent)
    groups = defaultdict(list)
    for name, highway, geometry in zip(columns[0][keep], columns[1][keep], intersection(ways[keep], extent)):
        key = (2 if highway == "secondary" else 1, (name or "").strip())
        for piece in get_parts(geometry):
            if piece.geom_type == "LineString" and piece.length:
                groups[key].append(piece)

    features = []
    for (level, name), parts in groups.items():
        # Join only coincident endpoints. Do not interpolate missing roads.
        merged = get_parts(line_merge(MultiLineString(parts))) if name else parts
        lines = []
        for line in sorted(merged, key=lambda item: -item.length):
            points = []
            for lon, lat in line.simplify(TOLERANCE, preserve_topology=False).coords:
                point = [round(lon, 5), round(lat, 5)]
                if not points or points[-1] != point:
                    points.append(point)
            if len(points) >= 2:
                lines.append(points)
        if lines:
            longest = max(piece.length for piece in merged)
            features.append((level, not name, -longest, name, lines))
    return [{"name": name, "level": level, "lines": lines}
            for level, _, _, name, lines in sorted(features)]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input", type=Path, default=ROOT / ".local", help="Directory containing both PBF files")
    parser.add_argument("--out", type=Path, default=ROOT / "data", help="Output directory")
    args = parser.parse_args()
    args.out.mkdir(exist_ok=True, parents=True)
    for city, (filename, digest, bounds) in SOURCES.items():
        rows = extract(args.input / filename, digest, bounds)
        if not rows:
            raise ValueError(f"No roads extracted for {city}")
        data = (json.dumps(rows, ensure_ascii=False, separators=(",", ":")) + "\n").encode("utf-8")
        path = args.out / f"roads-{city}.json"
        path.write_bytes(data)
        print(path.name, len(rows), "groups,", len(data), "bytes,", hashlib.sha256(data).hexdigest(), flush=True)


if __name__ == "__main__":
    main()
