"""Run from repository root with Python and NumPy after replacing map tiles."""
import gzip
import json
import struct
from pathlib import Path

import numpy as np


def simplify(raw, step):
    magic, version, n, t, flags, *origin, scale = struct.unpack_from("<4s4I4f", raw)
    assert magic == b"UMSH" and version == 2
    xyz = np.frombuffer(raw, "<u2", 3*n, 36).reshape(3, n).cumsum(1, dtype="<u2")
    channels = 6 if flags & 1 else 4
    attrs = np.frombuffer(raw, "u1", channels*n, 36+6*n).reshape(channels, n)
    indices = np.frombuffer(raw, "<u2", 3*t, 36+(6+channels)*n).cumsum(dtype="<u2")

    # Cluster adjacent vertices and keep the original triangle connectivity.
    grid = np.floor(xyz * scale / step).astype(np.int64)
    keys = (grid[0] << 32) | (grid[1] << 16) | grid[2]
    _, first, group, counts = np.unique(keys, return_index=True, return_inverse=True, return_counts=True)
    faces = group[indices].reshape(-1, 3)
    a, b, c = faces.T
    faces = faces[(a != b) & (b != c) & (a != c)]
    used, remap = np.unique(faces.ravel(), return_inverse=True)
    if not len(used):
        return b""
    # Snap centroids to 1/16 of the cluster width for better delta compression.
    unit = max(step/16, scale)
    pos = np.array([np.bincount(group, x)/counts for x in xyz])[:, used]
    pos = np.rint(pos * scale/unit).astype("<u2")
    head = struct.pack("<4s4I4f", magic, version, len(used), len(faces), flags, *origin, unit)
    delta = np.diff(pos, axis=1, prepend=np.zeros((3, 1), dtype="<u2"))
    return (head + delta.tobytes() + attrs[:, first[used]].tobytes()
            + np.diff(remap, prepend=0).astype("<u2").tobytes())


for path in Path("data").glob("*/manifest.json"):
    manifest = json.loads(path.read_text(encoding="utf8"))
    step = manifest["voxel_size"] * (5 if manifest["has_feat"] else 7)
    parts = [simplify(gzip.decompress((path.parent/t["file"]).read_bytes()), step)
             for t in manifest["tiles"]]
    bundle = b"".join(struct.pack("<I", len(p)) + p for p in parts)
    packed = gzip.compress(bundle, compresslevel=6, mtime=0)
    (path.parent/"preview-v1.bin").write_bytes(packed)
    print(path, len(packed), flush=True)
