# Online Semantic LiDAR SLAM — Interactive 3D Showcase

Interactive, zero-backend WebGL2 showcase displaying compressed 3D semantic, feature-clustering (PCA-RGB / 24-Cluster / TTA), pose-graph loop-closed, and HD LiDAR intensity lane maps reconstructed by an online semantic LiDAR SLAM pipeline.

**Live Demo:** https://gisbi-kim.github.io/online-semantic-lidar-slam/

## Full-resolution source maps

| Sequence | Triangles | Welded Verts | Raw GPU VBO | Transfer (`gz`) | Ratio | Tiles (Max) | PGO Loops | HD Lanes |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| **`kitti_06`** | 6.11M | 4.47M | 332.4 MB | 41.79 MB | 8.0× | 107 (0.59 MB) | 8 | 528,634 |
| **`kitti_07`** | 5.76M | 4.23M | 313.4 MB | 41.52 MB | 7.5× | 99 (0.61 MB) | 2 | 295,009 |
| **`oxford_kc3`** | 2.61M | 2.25M | 156.8 MB | 20.83 MB | 7.5× | 52 (0.64 MB) | 5 | — (PCA/TTA) |
| **`nc_quad_easy`** | 2.24M | 2.00M | 134.8 MB | 17.38 MB | 7.8× | 38 (0.59 MB) | 6 | — (PCA/TTA) |
| **`mulran_dcc02`** | 5.42M | 4.06M | 294.5 MB | 44.75 MB | 6.6× | 100 (0.70 MB) | 55 | 677,198 |
| **`kaist02`** | 1.80M | 1.30M | 97.6 MB | 16.15 MB | 6.0× | 33 (0.68 MB) | 78 | 749,631 |
| **Total** | **23.95M** | **18.31M** | **1,329.5 MB** | **182.42 MB** | **7.3×** | **429 (≤0.70 MB)** | **154** | **2.25M** |

## Compact Binary Tile Format

All scenes are tiled into 64 m spatial chunks, baked with spatiotemporal SE(3) pose graph optimization, vertex-welded, 3D Morton-sorted, quantized, and compressed with `gzip -9`. The browser decodes tiles natively using `DecompressionStream("gzip")` with zero external decoder dependencies.

- **`UMSH02` (`tiles/t_XXX.umsh.gz`)**: 36-byte header + SoA wrapping delta-encoded `uint16` XYZ + 2-byte octahedral `int8` normals + `uint8` semantic/cluster ID + `uint8` confidence + optional `uint16` feature attributes (PCA-RGB & raw probe class) + wrapping delta-encoded `uint16` indexed triangles.
- **`ULAN01` (`lanes.ulan.gz`)**: 28-byte header + 6 cm deduplicated, Morton-sorted, delta-encoded `uint16` XYZ + `uint8` intensity score.

## Viewer Features

- Progressive near-to-far parallel tile streaming with live transfer progress
- Semantic filtering, Epistemic Confidence, Normal, Height, Clay, PCA-RGB, 24-Cluster, and TTA A/B views
- HD LiDAR intensity lane-marking overlay (`White` / `Amber` / `Cyan`, cutoff & mark width controls)
- See-Through shell cutaway (`C`), Z-slice ceiling cut, trajectory & loop-closure arcs
- Tour Drive playback (`Follow` / `Inside` / `Orbit` / `Top` cameras with persistent zoom)
- Desktop & tablet touch/stylus support (double-click/double-tap surface pivot, pinch-zoom, collapsible drawers, fullscreen)

## Fast first view

Run `python build_previews.py` with NumPy installed after exporting tiles or changing their order. Each map has a quick mesh followed by a more detailed overview. Both gzip streams contain length-prefixed UMSH blocks in manifest order. Where available the overview also contains a downsampled ULAN block. Shared cluster centers align neighboring tiles. Update asset versions in the builder, index.html and app.js when replacing cached data.

The overview meter covers both bundles. Semantic percentages come from the original vertices and picking uses the visible geometry. Zooming in or driving streams nearby original tiles and full lane markings on demand. A long tour can eventually load the full map. Desktop browsers may cache other quick meshes while idle.
