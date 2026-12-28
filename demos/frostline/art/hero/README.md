# Portrait geometry

`head.mesh` and `eyes.mesh` are derived from the isolated realistic sculpting
head and sclera meshes of [Blender Studio's Human Base Meshes](https://www.blender.org/download/demo-files/),
released under CC0. [Source archive, v1.4.1](https://mirror.blender.org/demo/asset-bundles/human-base-meshes/human-base-meshes-bundle-v1.4.1.zip)
SHA-256 `811f43accbb31a88266d932f8f5563b2d13586fca0ba2693aad1f5fe582b3515`.

The geometry was reoriented to +Y up, +Z forward, centered between the eyes,
subdivided once with Catmull–Clark, triangulated, and quantized. The
little-endian P3D indexed surface format stores coordinates in 0.001 cm units.
Only these two meshes are part of the game. The original CC0 dedication
continues to apply to the source geometry.
