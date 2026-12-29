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
| **`mulran_dcc02`** | 21.83M | 17.37M | 1186.5 MB | 157.14 MB | 7.6× | 398 (0.62 MB) | 56 | 432,451 |
| **`kaist02`** | 22.06M | 17.74M | 1199.0 MB | 159.79 MB | 7.5× | 410 (0.59 MB) | 78 | 534,803 |
| **Total** | 60.62M | 48.06M | 3322.9 MB | 438.45 MB | 7.6× | 1104 | 155 | 1,790,897 |

## Compact Binary Tile Format

All scenes are tiled into 64 m spatial chunks, vertex-welded, 3D Morton-sorted, quantized, and compressed with `gzip`. The browser decodes tiles natively using `DecompressionStream("gzip")` with zero external decoder dependencies.

- **`UMSH02` (`tiles/t_XXX.umsh.gz`)**: 36-byte header + SoA wrapping delta-encoded `uint16` XYZ + 2-byte octahedral `int8` normals + `uint8` semantic/cluster ID + `uint8` confidence + optional `uint16` feature attributes (PCA-RGB & raw probe class) + wrapping delta-encoded `uint16` indexed triangles.
- **`ULAN01` (`lanes.ulan.gz`)**: 28-byte header + 6 cm deduplicated, Morton-sorted, delta-encoded `uint16` XYZ + `uint8` intensity score.

## MulRan pose correction

DCC02 and KAIST02 use the RKO-LIO Turbo live worker with cached Utonia predictions and the final estimated pose graph. No ground-truth poses enter map generation. Mesh tiles retain odometry coordinates and a 16-bit keyframe ID (UMSH02 flag 0x02). The browser runs the live viewer's Gaussian blend over 6 keyframes on either side once per loaded level of detail. Lane points and trajectory samples already carry their keyframe correction.

A block can be allocated by a free-space ray before the surface is seen. For these exports we select the scan with the most sampled returns in each block (every second scan, every fifth beam, 1 to 100 m range in odometry coordinates). Unsupported blocks inherit the nearest supported neighbor within 1.8 block widths or retain the allocation keyframe. This estimates observation time at block resolution, so revisited surfaces can still show seams.

## Viewer Features

- Toggle the mesh with **M** or the top-bar Mesh button. On lane maps this isolates the markings and restores the previous overlay settings when the mesh returns.
- Progressive near-to-far parallel tile streaming with live transfer progress
- Semantic filtering, Epistemic Confidence, Normal, Height, Clay, PCA-RGB, 24-Cluster, and TTA A/B views
- HD LiDAR intensity lane-marking overlay (Amber by default, optional Cyan, cutoff and mark width controls)
- Adjustable trajectory width from 1 to 12 screen pixels, defaulting to 4 under Display Options
- See-Through shell cutaway (`C`), Z-slice ceiling cut, trajectory & loop-closure arcs
- Tour Drive playback (`Follow` / `Inside` / `Orbit` / `Top` cameras with persistent zoom)
- Desktop & tablet touch/stylus support (double-click/double-tap surface pivot, pinch-zoom, collapsible drawers, fullscreen)

## Fast first view

Run `python build_previews.py` with NumPy installed after exporting tiles or changing their order. Each map has a quick mesh followed by a more detailed overview. Both gzip streams contain length-prefixed UMSH blocks in manifest order. Where available the overview also contains a downsampled ULAN block. Shared cluster centers align neighboring tiles. Update asset versions in the builder, index.html and app.js when replacing cached data.

The overview meter covers both bundles. Semantic percentages come from the original vertices and picking uses the visible geometry. Zooming in or driving streams nearby original tiles and full lane markings on demand. A long tour can eventually load the full map. Desktop browsers may cache other quick meshes while idle.

For MulRan exports, check the entire route before publishing. The preview builder checks 5 m XY cells along the trajectory against occupied mesh cells and their eight neighbors. It rejects a map if more than 1% of samples have no nearby vertices. To refresh just those maps, run `python build_previews.py mulran_dcc02 kaist02`.
