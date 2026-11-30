"""Export the parts for the interactive assembly viewer (enclosure/viewer/index.html).

    python export_viewer.py          # run after selene_enclosure.py; writes viewer/models/*.json

Writes viewer/index.html: template.html with every mesh, the crystal profile and the face image inlined, so the page
is one self-contained file that works from any host, a sandboxed frame, or file:// (only Three.js comes from a CDN).
Meshes are welded, quantised to 0.01 mm as int16 and base64'd with their triangle indices; the crystal is sent as its
exact profile and lathed in the browser.
"""
import base64
import json
import math
from pathlib import Path

import cadquery as cq
import numpy as np

import selene_enclosure as S

HERE = Path(__file__).parent
OUT, VIEWER = HERE / "out", HERE / "viewer"
FACE = HERE.parent / "assets" / "face-arc.png"


def mesh_json(shape, tol=0.04, ang=0.2):
    verts, tris = shape.tessellate(tol, ang)
    v = np.array([(p.x, p.y, p.z) for p in verts])
    q = np.round(v / 0.01).astype(np.int32)
    uq, inv = np.unique(q, axis=0, return_inverse=True)
    t = inv.reshape(-1)[np.array(tris, dtype=np.int64)]
    t = t[(t[:, 0] != t[:, 1]) & (t[:, 1] != t[:, 2]) & (t[:, 0] != t[:, 2])]
    idx = t.astype(np.uint16 if len(uq) < 65536 else np.uint32)
    return dict(scale=0.01, count=int(len(uq)), idx32=bool(idx.dtype == np.uint32),
                pos=base64.b64encode(uq.astype(np.int16).tobytes()).decode(), idx=base64.b64encode(idx.tobytes()).decode())


def main():
    load = lambda n: cq.importers.importStep(str(OUT / f"{n}.step")).val()
    tool = load("lens_ring_tool")
    h = tool.BoundingBox().zlen
    meshes = {
        "bezel": mesh_json(load("bezel_body")),
        "lens_ring": mesh_json(load("lens_ring"), 0.02, 0.15),                  # local coords, placed by the page
        "retainer": mesh_json(load("retainer_ring").translate(cq.Vector(0, 0, S.Z_LEDGE))),
        "cover": mesh_json(load("back_cover").translate(cq.Vector(0, 0, S.L_BODY - S.COVER_T)), 0.06, 0.3),
        "stand": mesh_json(load("stand").translate(cq.Vector(0, -(34 + S.R_OUT - 12), S.L_BODY / 2 - 22))),
        "tool": mesh_json(tool.rotate((0, 0, 0), (1, 0, 0), 180).translate(cq.Vector(0, 0, h)), 0.06, 0.3),  # prongs at z=0
    }

    # crystal profile (r, z) in clock coordinates
    z = S._lens_z(S.LENS_EDGE)
    p, za, a, n = z["p"], z["z_apex"], S.LENS_D / 2, 64
    front = [(a * i / n, za + p["outer"](a * i / n)) for i in range(n + 1)]
    rb = math.sqrt(p["Ri"] ** 2 - (p["Ro"] - S.LENS_H) ** 2)
    back = [(a, za + S.LENS_H), (rb, za + S.LENS_H)] + [(rb * i / n, za + p["inner"](rb * i / n)) for i in range(n, -1, -1)]
    pts = []
    for q in front + back:
        if not pts or math.dist(q, pts[-1]) > 1e-6:
            pts.append(q)
    crystal = [[round(r, 3), round(zz, 3)] for r, zz in pts]

    # placement: ring drawn with its pads just touching the glass, rotated so its thread sits centred in the bezel's,
    # and the section plane chosen to pass through a finger pad near the top
    zb = z["z_back"]
    lead = S.THREAD_P * S.THREAD_STARTS
    phi = ((zb - S.Z_REC) % S.THREAD_P) / lead * 360
    r_mid = (S.FINGER_IN + S.FINGER_OUT) / 2
    pitch = 360 / S.FINGERS
    pad0 = pitch - math.degrees(1.2 / r_mid) - math.degrees(4 / r_mid) / 2
    cut = min(((pad0 + phi + pitch * k) % 360 for k in range(S.FINGERS)), key=lambda x: abs(x - 90))
    meta = dict(Z_DISP=S.Z_DISP, RIM_T=S.RIM_T, GLASS_D=S.GLASS_D, ACTIVE_D=S.ACTIVE_D, Z_LEDGE=S.Z_LEDGE,
                L_BODY=S.L_BODY, ring_z=zb, ring_L=S.RING_L, ring_phi=phi, cut_deg=cut, lead=lead,
                preload=S.LENS_PRELOAD, R_OUT=S.R_OUT, PANEL_FRAME_D=S.PANEL_FRAME_D, r_ins=(S.R_SEAT + S.R_IN) / 2,
                Z_AP=S.Z_AP, R_AP=S.R_AP, Z_REC=S.Z_REC, apex=-za, FOAM_T=S.FOAM_T, R_SEAT=S.R_SEAT)
    from io import BytesIO
    from PIL import Image
    buf = BytesIO()
    Image.open(FACE).convert("RGB").save(buf, "JPEG", quality=88)
    data = dict(meta={k: round(v, 3) for k, v in meta.items()}, crystal=crystal, meshes=meshes,
                face=base64.b64encode(buf.getvalue()).decode())
    blob = json.dumps(data, separators=(",", ":")).replace("</", "<\\/")
    page = (VIEWER / "template.html").read_text()
    page = page.replace("<body>\n", '<body>\n<script type="application/json" id="selene-data">' + blob + "</script>\n", 1)
    (VIEWER / "index.html").write_text(page)
    print(f"viewer → {VIEWER / 'index.html'} ({len(page) // 1024} KB)")


if __name__ == "__main__":
    main()
