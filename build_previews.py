"""Run from repository root with Python and NumPy after replacing map tiles."""
import gzip
import json
import struct
from pathlib import Path

import numpy as np


def cluster(raw, step):
    magic, version, n, t, flags, *origin, scale = struct.unpack_from("<4s4I4f", raw)
    assert magic == b"UMSH" and version == 2
    xyz = np.frombuffer(raw, "<u2", 3*n, 36).reshape(3, n).cumsum(1, dtype="<u2")
    channels = 6 if flags & 1 else 4
    attrs = np.frombuffer(raw, "u1", channels*n, 36+6*n).reshape(channels, n)
    indices = np.frombuffer(raw, "<u2", 3*t, 36+(6+channels)*n).cumsum(dtype="<u2")

    # Cluster adjacent vertices and keep the original triangle connectivity.
    world = xyz * scale + np.array(origin)[:, None]
    grid = np.floor(world / step + 0.37).astype(np.int64) + 32768
    assert grid.min() >= 0 and grid.max() < 65536
    keys = (grid[0] << 32) | (grid[1] << 16) | grid[2]
    keys, first, group, counts = np.unique(keys, return_index=True, return_inverse=True, return_counts=True)
    faces = group[indices].reshape(-1, 3)
    a, b, c = faces.T
    faces = faces[(a != b) & (b != c) & (a != c)]
    used, remap = np.unique(faces.ravel(), return_inverse=True)
    sums = np.array([np.bincount(group, x) for x in world])
    return keys, sums, counts, used, attrs[:, first[used]], remap


def encode(centers, unit, attrs, remap):
    if not len(remap):
        return b""
    # Six bits per octahedral normal component for distant shading only.
    attrs[:2] = (attrs[:2] & 252) | 2
    magic, version, flags = b"UMSH", 2, int(len(attrs) == 6)
    origin = centers.min(1)
    pos = centers - origin[:, None]
    assert pos.max() <= 65535
    pos = pos.astype("<u2")
    origin = origin * unit
    head = struct.pack("<4s4I4f", magic, version, pos.shape[1], len(remap)//3, flags, *origin, unit)
    delta = np.diff(pos, axis=1, prepend=np.zeros((3, 1), dtype="<u2"))
    return (head + delta.tobytes() + attrs.tobytes()
            + np.diff(remap, prepend=0).astype("<u2").tobytes())


def lane_overview(path):
    raw = gzip.decompress(path.read_bytes())
    magic, version, n, *origin, scale = struct.unpack_from("<4sII4f", raw)
    xyz = np.frombuffer(raw, "<u2", 3*n, 28).reshape(3,n).cumsum(1, dtype="<u2")
    scores = np.frombuffer(raw, "u1", n, 28+6*n)
    # Keep the strongest return in each small cell for distant views.
    grid = np.floor(xyz * scale / 0.28).astype(np.int64)
    keys = (grid[0] << 32) | (grid[1] << 16) | grid[2]
    order = np.lexsort((-scores.astype(int), keys))
    keep = order[np.r_[True, np.diff(keys[order]) != 0]]
    header = struct.pack("<4sII4f", magic, version, len(keep), *origin, scale)
    return header + np.diff(xyz[:,keep], axis=1, prepend=np.zeros((3,1), "<u2")).tobytes() + scores[keep].tobytes()


def mesh_blocks(raws, step):
    # A shared grid and shared centroids prevent cracks between neighboring tiles.
    chunks = [cluster(raw, step) for raw in raws]
    keys, sums, counts = [np.concatenate(values, axis=-1) for values in list(zip(*chunks))[:3]]
    _, group = np.unique(keys, return_inverse=True)
    weights = np.bincount(group, counts)
    unit = step/16
    centers = np.rint([np.bincount(group, x)/weights/unit for x in sums])
    parts = []
    offset = 0
    for k, _, _, used, attrs, remap in chunks:
        parts.append(encode(centers[:, group[offset + used]], unit, attrs, remap))
        offset += len(k)
    return parts


def pack(parts):
    blocks = b"".join(struct.pack("<I", len(p)) + p for p in parts)
    return gzip.compress(blocks, compresslevel=7, mtime=0)


def build(path):
    m = json.loads(path.read_text(encoding="utf8"))
    raws = []
    counts = np.zeros((2,7), dtype=np.int64)
    # A complete lane file can mask a truncated mesh. Check the actual vertices
    # against the driving route before writing either overview.
    occupied = set()
    for tile in m["tiles"]:
        raw = gzip.decompress((path.parent/tile["file"]).read_bytes())
        n = struct.unpack_from("<I", raw, 8)[0]
        if m["ego_rig"] == "mulran":
            x, y, _, scale = struct.unpack_from("<4f", raw, 20)
            xy = np.frombuffer(raw, "<u2", 2*n, 36).reshape(2, n).cumsum(1, dtype="<u2")
            gx, gy = np.floor((xy * scale + np.array([[x], [y]])) / 5).astype(np.int64)
            occupied.update(np.unique(gx * 1000000 + gy).tolist())
        sem = np.frombuffer(raw, "u1", n, 36+8*n) & 7
        original = sem
        if m["has_feat"]:
            hi = np.frombuffer(raw, "u1", n, 36+11*n)
            original = np.where(hi & 128, (hi >> 4) & 7, sem)
        for row, values in zip(counts, (sem, original)):
            row += np.bincount(values, minlength=8)[:7]
        raws.append(raw)
    if m["ego_rig"] == "mulran":
        route = np.floor(np.asarray(m["trajectory"])[:, :2] / 5).astype(np.int64)
        missing = sum(not any((x+i)*1000000 + y+j in occupied
                              for i in (-1, 0, 1) for j in (-1, 0, 1)) for x, y in route)
        if missing > 0.01 * len(route):
            raise ValueError(f"{path}: no mesh near {missing}/{len(route)} trajectory samples")
    # The long MulRan routes span several times the area of the other maps.
    quick_step, overview_step = (6.2, 3.05) if m["has_feat"] else (8.3, 3.46)
    if m["ego_rig"] == "mulran":
        quick_step, overview_step = 11, 4.8
    quick = pack(mesh_blocks(raws, m["voxel_size"] * quick_step))
    (path.parent/"quick-v2.bin").write_bytes(quick)
    parts = mesh_blocks(raws, m["voxel_size"] * overview_step)
    if m["has_lanes"]:
        parts.append(lane_overview(path.parent/m["lanes_file"]))
    packed = pack(parts)
    (path.parent/"overview-v2.bin").write_bytes(packed)
    print(path, len(quick), len(packed), flush=True)
    return dict(counts=counts.tolist(), size=len(packed), quick=len(quick))


if __name__ == "__main__":
    import sys
    catalog = Path("data/catalog.json")
    data = json.loads(catalog.read_text(encoding="utf8"))
    for entry in data["datasets"]:
        if sys.argv[1:] and entry["id"] not in sys.argv[1:]:
            continue
        path = catalog.parent/entry["id"]/"manifest.json"
        manifest = json.loads(path.read_text(encoding="utf8"))
        for key in entry.keys() & manifest.keys():
            entry[key] = manifest[key]
        entry["overview"] = build(path)
    data["total_gz_mb"] = round(sum(m["stats"]["gz_total_mb"] for m in data["datasets"]), 2)
    catalog.write_text(json.dumps(data, indent=2) + "\n", encoding="utf8")
