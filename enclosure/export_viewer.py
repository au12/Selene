"""Build the interactive assembly viewer: viewer/index.html from viewer/template.html.

    python export_viewer.py [face]   # run after any geometry change (make enclosure does); face = desk (default) | noir | arc

Every mesh, the crystal profile and the face image are inlined, so the page is one self-contained file that works
from any host, a sandboxed frame or file:// (only Three.js comes from a CDN, as classic scripts). Meshes are welded,
quantised to 0.01 mm as int16 and base64'd with their triangle indices; the crystal is lathed in the browser from its
exact profile. Parts are in clock coordinates, not their print poses.
"""
import base64
import json
import math
from io import BytesIO
from pathlib import Path

import numpy as np
from PIL import Image

import selene_enclosure as S

HERE = Path(__file__).parent
VIEWER = HERE / "viewer"
ASSETS = HERE.parent / "assets"


def mesh_json(wp, tol=0.04, ang=0.2):
    verts, tris = wp.val().tessellate(tol, ang)
    v = np.array([(p.x, p.y, p.z) for p in verts])
    q = np.round(v / 0.01).astype(np.int32)
    uq, inv = np.unique(q, axis=0, return_inverse=True)
    t = inv.reshape(-1)[np.array(tris, dtype=np.int64)]
    t = t[(t[:, 0] != t[:, 1]) & (t[:, 1] != t[:, 2]) & (t[:, 0] != t[:, 2])]
    idx = t.astype(np.uint16 if len(uq) < 65536 else np.uint32)
    return dict(scale=0.01, count=int(len(uq)), idx32=bool(idx.dtype == np.uint32),
                pos=base64.b64encode(uq.astype(np.int16).tobytes()).decode(), idx=base64.b64encode(idx.tobytes()).decode())


def main(face="desk", out=None):
    meshes = {"body": mesh_json(S.body(), 0.05, 0.25), "bezel": mesh_json(S.bezel(), 0.03, 0.15),
              "seat_ring": mesh_json(S.seat_ring(), 0.02, 0.15), "key": mesh_json(S.key(), 0.02, 0.2)}
    g = S._G[S.LENS_EDGE]
    p, za, a, n = g["p"], g["z_apex"], S.LENS_D / 2, 64
    front = [(a * i / n, za + p["outer"](a * i / n)) for i in range(n + 1)]
    rb = math.sqrt(p["Ri"] ** 2 - (p["Ro"] - S.LENS_H) ** 2)
    back = [(a, za + S.LENS_H), (rb, za + S.LENS_H)] + [(rb * i / n, za + p["inner"](rb * i / n)) for i in range(n, -1, -1)]
    pts = []
    for q in front + back:
        if not pts or math.dist(q, pts[-1]) > 1e-6:
            pts.append(q)
    meta = dict(Z_DISP=S.Z_DISP, RIM_T=S.RIM_T, GLASS_D=S.GLASS_D, ACTIVE_D=S.ACTIVE_D, Z_LEDGE=S.Z_LEDGE,
                L_BODY=S.L_BODY, R_OUT=S.R_OUT, PANEL_FRAME_D=S.PANEL_FRAME_D, Z_AP=S.Z_AP, R_AP=S.R_AP,
                z_rib=S.Z_RIB_NOM, sr_bot=S.Z_RIB_NOM + S.SR_H, foam_c=S.FOAM_T - S.FOAM_COMP, seam=S.SEAM,
                lead=S.THREAD_P * S.THREAD_STARTS, thread_l=S.THREAD_L, apex=-za, foot_y=-(S.R_OUT + S.FOOT_DROP),
                foot_w=S.FOOT_W, cut_deg=90.0)
    buf = BytesIO()
    Image.open(ASSETS / f"face-{face}.png").convert("RGB").save(buf, "JPEG", quality=88)
    data = dict(meta={k: round(v, 3) for k, v in meta.items()}, crystal=[[round(r, 3), round(z, 3)] for r, z in pts],
                meshes=meshes, face=base64.b64encode(buf.getvalue()).decode())
    blob = json.dumps(data, separators=(",", ":")).replace("</", "<\\/")
    page = (VIEWER / "template.html").read_text()
    page = page.replace("<body>\n", '<body>\n<script type="application/json" id="selene-data">' + blob + "</script>\n", 1)
    out = Path(out) if out else VIEWER / "index.html"
    out.write_text(page)
    print(f"viewer → {out} ({len(page) // 1024} KB)")


if __name__ == "__main__":
    import sys
    main(*sys.argv[1:3])
