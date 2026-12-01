"""Selene desk clock enclosure — parametric CadQuery model, after the Casio GMQ-100 "Moon Graph".

    python selene_enclosure.py            # exports STEP + STL + 3MF for every part into ./out (print-oriented)
    python selene_enclosure.py --check    # prints the crystal/stack clearance report only

Four printed parts, no screws, no inserts, no tools:

  body       one piece, printed back-down: rolled back, integral GMQ-style foot, top bar-key bracket, rear buttons,
             speaker, display ledge and the thread the bezel screws onto. Everything loads from the front.
  bezel      the whole front roll plus the crystal lip; screws on by hand until it bottoms on the seam (hard stop:
             the seam always closes flush and the stack compression is always the same).
  seat_ring  sits on the display's foam strip and carries the crystal on a continuous rib.
  key        the GMQ bar key on top; snaps in from outside over a 12×12 tactile switch.

Stack, front to back: bezel lip → crystal → seat-ring rib → seat ring → foam strip → display → body ledge.
The foam is the only spring: it takes up every tolerance and cushions the glass, which is held all the way round
by two continuous contacts, never by points, plastic springs or screws.

The lip touches the dome's FRONT face at r = AP_D/2 and the rib touches its BACK face at r ≈ 51.3, just inside
where a plane-cut rim begins. Spherical-shell geometry then makes the distance between those two contacts the same
(within ~0.1 mm) whichever way the rim was finished (flat, ground to diameter, or square to the dome), so the glass
you measured fits without knowing how its edge was ground. `--check` proves it for all three at ±FIT_CLR.

Board: Waveshare ESP32-P4-WIFI6-Touch-LCD-4C (round cover glass Ø126, active area Ø101.5).

Coordinates: clock axis = Z (front face of the bezel at z=0, back at z=+L_BODY), +Y = top of the clock.
Looking at the FRONT (from -Z), +X is the viewer's LEFT; looking at the back (from +Z), +X is to the right, which is
how the back features are laid out (what you see when wiring).
"""
import math
import sys
from pathlib import Path

import cadquery as cq

# ───────────────────────────── measure me ─────────────────────────────
GLASS_D = 126.0        # display cover-glass outline diameter
ACTIVE_D = 101.5       # visible LCD area diameter
RIM_T = 2.2            # display glass thickness at its rim
PANEL_FRAME_D = 114.0  # LCD frame behind the glass; nothing of the module may sit outside this behind the glass
FOAM_T = 1.5           # free thickness of the adhesive foam strip between seat ring and display glass
FOAM_COMP = 0.5        # designed compression of that strip with the bezel screwed home

LENS_D = 109.5         # domed crystal: outside diameter (4 5/16" clock glass)
LENS_T = 1.57          # crystal: glass thickness at the rim
LENS_H = 13.51         # crystal: overall height lying dome-down on a flat surface (apex → top of rim)
LENS_EDGE = "plane"    # rim finish drawn for the reference crystal only: "plane" · "cyl" · "radial" (all are checked)

# ───────────────────────────── GMQ-100 proportions ────────────────────
R_OUT = 69.0           # body radius (Ø138: crystal 0.79 D; the GMQ's ~0.83 D is limited here by the Ø126 display)
L_BODY = 55.0          # depth, bezel face → back (0.40 D, as the GMQ)
R_ROLL = 13.0          # front and back edge roll (≈0.1 D); the first 45° of each is a chamfer so it prints flat
WALL = 3.0
FOOT_W = 91.0          # foot width (0.66 D)
FOOT_DROP = 3.3        # foot bottom below the body circle (≈0.025 D)
FOOT_R = 6.0           # foot corner and blend radius
KEY_W, KEY_D, KEY_RISE = 36.0, 13.0, 5.5   # bar key: width (0.26 D), depth, height above the body top
KEY_ZC = 30.5          # key centre, depth from the front face

# ───────────────────────────── crystal capture ────────────────────────
FIT_CLR = 0.2          # printed-fit clearance throughout (well-tuned printer)
AP_D = 107.0           # bezel aperture = contact circle on the dome's front face
LIP_AP = 1.6           # lip thickness at the aperture edge
AP_CHAMFER = 0.6
SEAT_ANGLE = 15.0      # seat cone behind the contact edge; shallower than the dome, so the glass edge never touches
LENS_POCKET_R = 55.6   # bore around the crystal edge
Z_POCKET = 2.6         # bezel material in front of the seat ring's flange
SR_IN, RIB_IN, RIB_OUT, RIB_H = 50.9, 51.0, 51.5, 0.5    # seat ring bore and its contact rib
SR_OUT = 62.0          # seat ring outside radius
SR_MIN_T = 0.9         # thinnest seat-ring section, under the glass edge
DISP_CLR = 0.3         # radial clearance around the display glass

# ───────────────────────────── bezel thread ───────────────────────────
THREAD_P = 2.5         # thread spacing; 2 starts → 5 mm per turn
THREAD_STARTS = 2
THREAD_H = 0.9         # depth (45° flanks: no supports for either part)
THREAD_CREST = 0.35
THREAD_L = 4.5         # engaged length, in front of the seam
BODY_THREAD_ROOT = 64.9

# ───────────────────────────── electronics ────────────────────────────
REAR_BTN_D = 12.2      # 12 mm momentary panel buttons
REAR_BTN_PITCH = 24.0
REAR_BTN_Y = -14.0
PIN_XY = (48.0, -14.0) # 12/24 pinhole (6×6 tactile behind it)
SPEAKER_D = 40.0
SPEAKER_Y = 18.0
SWITCH_W, SWITCH_H = 12.0, 5.0   # top key switch: 12×12 tactile, total height incl. plunger (12×12×5 low profile)

# ───────────────────────────── derived ────────────────────────────────
R_AP = AP_D / 2
Z_AP = LIP_AP
Z_SEAT = Z_AP + (LENS_D / 2 + 0.2 - R_AP) * math.tan(math.radians(SEAT_ANGLE))
SEAM = R_ROLL                                # bezel / body seam (end of the front roll)
Z_BACKROLL = L_BODY - R_ROLL
R_IN = R_OUT - WALL
R_DISP = GLASS_D / 2 + DISP_CLR
BODY_THREAD_CREST = BODY_THREAD_ROOT + THREAD_H
BZ_THREAD_MIN = BODY_THREAD_ROOT + FIT_CLR   # bezel (internal) thread crest
BZ_THREAD_MAJ = BODY_THREAD_CREST + FIT_CLR
Y_FLOOR = R_IN - 3.0 - SWITCH_H              # key switch seat; switch top = Y_FLOOR + SWITCH_H
OUT = Path(__file__).parent / "out"
EDGES = ("plane", "cyl", "radial")
S45 = math.sin(math.radians(45))


def roll_r(z):
    """Outer radius of the front roll at depth z (45° chamfer, then the arc to R_OUT)."""
    c = R_OUT - R_ROLL
    z45 = R_ROLL * (1 - S45)
    if z <= z45:
        return c + R_ROLL * S45 - z45 + z
    if z >= R_ROLL:
        return R_OUT
    return c + math.sqrt(R_ROLL ** 2 - (R_ROLL - z) ** 2)


# ───────────────────────────── crystal geometry ───────────────────────
def lens_profiles():
    """Sphere radius and back-of-rim shape for each rim finish, from LENS_D / LENS_T / LENS_H (depths from apex)."""
    a, t, H = LENS_D / 2, LENS_T, LENS_H

    def solve(f, lo=a + t + 0.5, hi=2000.0):
        for _ in range(200):
            mid = (lo + hi) / 2
            (lo, hi) = (mid, hi) if f(lo) * f(mid) > 0 else (lo, mid)
        return (lo + hi) / 2

    out = {}
    for edge in EDGES:
        if edge == "plane":            # rim face lies in the rim plane: H is the outer sag
            Ro = (a * a + H * H) / (2 * H)
        elif edge == "cyl":            # ground to diameter: H reaches the inner edge corner at r = a
            Ro = solve(lambda R: R - math.sqrt((R - t) ** 2 - a * a) - H)
        else:                          # edge square to the glass: inner corner at r = a·Ri/Ro
            Ro = solve(lambda R: R - (R - t) * math.sqrt(1 - (a / R) ** 2) - H)
        Ri = Ro - t
        outer = lambda r, Ro=Ro: Ro - math.sqrt(Ro * Ro - r * r)
        inner = lambda r, Ro=Ro, Ri=Ri: Ro - math.sqrt(Ri * Ri - r * r)
        if edge == "plane":
            r_back = math.sqrt(Ri * Ri - (Ro - H) ** 2)
            back = lambda r, r_back=r_back, inner=inner: inner(r) if r < r_back else H
            r_max = a
        elif edge == "cyl":
            back, r_max = inner, a
        else:
            back, r_max = inner, a * Ri / Ro
        out[edge] = dict(Ro=Ro, Ri=Ri, outer=outer, inner=inner, back=back, r_max=r_max)
    return out


_LP = lens_profiles()


def glass(edge):
    """Absolute z of the crystal's surfaces with its dome resting on the bezel lip."""
    p = _LP[edge]
    z_apex = Z_AP - p["outer"](R_AP)
    back = lambda r: z_apex + p["back"](min(r, p["r_max"]))
    z_rib = max(back(RIB_IN + i * (RIB_OUT - RIB_IN) / 20) for i in range(21))   # rearmost point over the rib
    return dict(p=p, z_apex=z_apex, back=back, outer=lambda r: z_apex + p["outer"](r), z_rib=z_rib)


_G = {e: glass(e) for e in EDGES}
Z_RIB_MIN = min(g["z_rib"] for g in _G.values())
Z_RIB_MAX = max(g["z_rib"] for g in _G.values())
Z_RIB_NOM = (Z_RIB_MIN + Z_RIB_MAX) / 2


def _seat_top():
    """Seat-ring top surface (depth below the rib top) clearing every rim finish, glass up to 0.3 off-centre."""
    pts, n, r1 = [], 24, LENS_POCKET_R - FIT_CLR
    for i in range(n + 1):
        r = RIB_OUT + (r1 - RIB_OUT) * i / n
        u = max(g["back"](min(r + 0.3, g["p"]["r_max"], LENS_D / 2)) - g["z_rib"] for g in _G.values())
        pts.append((r, max(u, 0.0) + 0.25))
    return pts


SEAT_TOP = _seat_top()
U_FLANGE = (Z_POCKET + FIT_CLR) - (Z_RIB_MIN - FIT_CLR)        # flange top, depth below the rib top
SR_H = max(max(u for _, u in SEAT_TOP) + SR_MIN_T, U_FLANGE + 1.4)
Z_DISP = Z_RIB_NOM + SR_H + (FOAM_T - FOAM_COMP)              # display glass front
Z_LEDGE = Z_DISP + RIM_T                                      # display glass back rests here
Z_SPIGOT = Z_DISP                                             # body spigot front face
Z_THREAD0 = SEAM - THREAD_L


# ───────────────────────────── helpers ────────────────────────────────
def _revolve(pts) -> cq.Workplane:
    return cq.Workplane("XZ").polyline(pts).close().revolve(360, (0, 0, 0), (0, 1, 0))


def _helix_band(r_in, r_out, w_in, w_out, z0, length):
    """Helical trapezoid band(s): THREAD_STARTS starts, lead = THREAD_P·starts."""
    lead = THREAD_P * THREAD_STARTS
    prof_pts = [(r_in, -w_in / 2), (r_out, -w_out / 2), (r_out, w_out / 2), (r_in, w_in / 2)]
    band = None
    for k in range(THREAD_STARTS):
        path = cq.Wire.makeHelix(pitch=lead, height=length, radius=r_in)
        s = cq.Workplane("XZ").polyline(prof_pts).close().sweep(cq.Workplane().add(path), isFrenet=True)
        s = s.rotate((0, 0, 0), (0, 0, 1), 360.0 / THREAD_STARTS * k).translate((0, 0, z0))
        band = s if band is None else band.union(s)
    return band


def _halfspace(origin, normal, size=600):
    """Solid filling the side of the plane (origin, normal) that the normal points into."""
    pl = cq.Plane(origin=origin, xDir=(1, 0, 0), normal=normal)
    return cq.Workplane(pl).rect(size, size).extrude(size)


def _rrect_xz(w, d, r, y0, h, zc):
    """Rounded rectangle in the XZ plane (w along x, d along z, centred on x=0, z=zc), extruded +Y from y0 by h."""
    sk = cq.Sketch().rect(w, d).vertices().fillet(r)
    return cq.Workplane("XZ", origin=(0, y0, zc)).placeSketch(sk).extrude(-h)


def _roll_profile(wp, z0, sign):
    """Append a 45°-chamfer-then-arc roll to a profile path, from (R_OUT, z0) towards the face at z0 + sign·R_ROLL."""
    c = R_OUT - R_ROLL
    a = math.radians(22.5)
    mid = (c + R_ROLL * math.cos(a), z0 + sign * R_ROLL * math.sin(a))
    p45 = (c + R_ROLL * S45, z0 + sign * R_ROLL * S45)
    return (wp.threePointArc(mid, p45)
            .lineTo(p45[0] - (R_ROLL - R_ROLL * S45), z0 + sign * R_ROLL))


# ───────────────────────────── parts ──────────────────────────────────
def bezel() -> cq.Workplane:
    """Front roll + crystal lip + internal thread. Clock coords = print pose (face down)."""
    z_step = Z_SPIGOT - FIT_CLR - 0.1
    wp = cq.Workplane("XZ").moveTo(BZ_THREAD_MAJ + 0.3, SEAM).lineTo(R_OUT, SEAM)
    wp = _roll_profile(wp, SEAM, -1)                                  # roll to the front face at z = 0
    prof = (wp.lineTo(R_AP + AP_CHAMFER, 0).lineTo(R_AP, AP_CHAMFER).lineTo(R_AP, Z_AP)
            .lineTo(LENS_D / 2 + 0.2, Z_SEAT).lineTo(LENS_POCKET_R, Z_SEAT).lineTo(LENS_POCKET_R, Z_POCKET)
            .lineTo(SR_OUT + FIT_CLR, Z_POCKET).lineTo(SR_OUT + FIT_CLR, z_step).lineTo(BZ_THREAD_MIN, z_step)
            .lineTo(BZ_THREAD_MIN, SEAM).close())
    bz = prof.revolve(360, (0, 0, 0), (0, 1, 0))
    lead = THREAD_P * THREAD_STARTS
    groove = _helix_band(BZ_THREAD_MIN - 0.05, BZ_THREAD_MAJ, THREAD_P - THREAD_CREST + 0.1,
                         THREAD_CREST + 2 * FIT_CLR, Z_THREAD0 - lead, THREAD_L + 2 * lead)
    groove = groove.intersect(cq.Workplane("XY").workplane(offset=Z_THREAD0).circle(BZ_THREAD_MAJ + 1)
                              .extrude(THREAD_L + 1))
    bz = bz.cut(groove)
    bz = bz.cut(_revolve([(BZ_THREAD_MIN - 0.01, SEAM + 0.01), (BZ_THREAD_MAJ + 0.31, SEAM + 0.01),
                          (BZ_THREAD_MIN - 0.01, SEAM - (BZ_THREAD_MAJ + 0.3 - BZ_THREAD_MIN))]))   # lead-in
    return bz


def seat_ring() -> cq.Workplane:
    """Crystal seat with a continuous rib; floats on the display's foam strip. Clock coords (rib top at Z_RIB_NOM)."""
    z0 = Z_RIB_NOM
    pts = [(SR_IN, z0 + RIB_H), (RIB_IN, z0 + RIB_H), (RIB_IN, z0), (RIB_OUT, z0)]
    pts += [(r, z0 + u) for r, u in SEAT_TOP]
    r_fl = LENS_POCKET_R - FIT_CLR
    pts += [(r_fl, z0 + U_FLANGE), (SR_OUT - 0.4, z0 + U_FLANGE), (SR_OUT, z0 + U_FLANGE + 0.4),
            (SR_OUT, z0 + SR_H), (SR_IN, z0 + SR_H)]
    return _revolve(pts)


def body() -> cq.Workplane:
    """Body with foot, back, key bracket and the bezel thread. Clock coords (exported back-down)."""
    zb = Z_BACKROLL
    wp = (cq.Workplane("XZ").moveTo(0, Z_SPIGOT).lineTo(BODY_THREAD_ROOT - 0.4, Z_SPIGOT)
          .lineTo(BODY_THREAD_ROOT, Z_SPIGOT + 0.4).lineTo(BODY_THREAD_ROOT, SEAM)
          .lineTo(R_OUT, SEAM).lineTo(R_OUT, zb))
    envelope = _roll_profile(wp, zb, +1).lineTo(0, L_BODY).close().revolve(360, (0, 0, 0), (0, 1, 0))
    b = envelope
    # bezel thread (external), 45° lead-in at the front
    lead = THREAD_P * THREAD_STARTS
    ridge = _helix_band(BODY_THREAD_ROOT - 0.05, BODY_THREAD_CREST, THREAD_P - THREAD_CREST + 0.1, THREAD_CREST,
                        Z_THREAD0 - lead, THREAD_L + 2 * lead)
    env = _revolve([(BODY_THREAD_ROOT - 0.5, Z_THREAD0), (BODY_THREAD_ROOT, Z_THREAD0),
                    (BODY_THREAD_CREST + 0.01, Z_THREAD0 + THREAD_H + 0.01), (BODY_THREAD_CREST + 0.01, SEAM - 0.3),
                    (BODY_THREAD_ROOT - 0.5, SEAM - 0.3)])
    b = b.union(ridge.intersect(env))

    # foot: wide flat GMQ foot under the body, front face at the seam, back raked 45° (prints without support)
    y_bot = -(R_OUT + FOOT_DROP)
    h = 30.0
    sk = (cq.Sketch().circle(R_OUT).push([(0, y_bot + h / 2)]).rect(FOOT_W, h).clean()
          .reset().vertices().fillet(FOOT_R))
    foot = cq.Workplane("XY").workplane(offset=SEAM).placeSketch(sk).extrude(L_BODY - SEAM)
    foot = foot.intersect(cq.Workplane("XY").center(0, -140).rect(400, 200).extrude(200)).cut(envelope)
    y_j = -math.sqrt(R_OUT ** 2 - (FOOT_W / 2) ** 2)
    foot = foot.cut(_halfspace((0, y_j - 1.0, zb), (0, S45, S45)))
    b = b.union(foot)
    try:
        b = b.edges(cq.selectors.BoxSelector((-FOOT_W / 2 - 1, y_bot - 0.5, SEAM - 0.5),
                                             (FOOT_W / 2 + 1, y_bot + 0.5, SEAM + 0.5))).chamfer(1.2)
    except Exception:
        pass

    # interior: display bore, ledge on a 45° cone, main cavity, rolled back
    z_l, t_l = Z_LEDGE, 1.5
    r_ledge = PANEL_FRAME_D / 2 + 1.5
    ci = R_IN - 10
    cav = (cq.Workplane("XZ").moveTo(0, Z_SPIGOT - 1).lineTo(R_DISP, Z_SPIGOT - 1).lineTo(R_DISP, z_l)
           .lineTo(r_ledge, z_l).lineTo(r_ledge, z_l + t_l).lineTo(R_IN, z_l + t_l + (R_IN - r_ledge))
           .lineTo(R_IN, zb).threePointArc((ci + 10 * S45, zb + 10 * S45), (ci, zb + 10))
           .lineTo(0, zb + 10).close())
    b = b.cut(cav.revolve(360, (0, 0, 0), (0, 1, 0)))
    # flex-cable relief at the bottom of the ledge (also shows which way up the display goes)
    b = b.cut(cq.Workplane("XY").workplane(offset=z_l - 0.01).center(0, -(R_DISP - 6)).rect(36, 14)
              .extrude(t_l + (R_IN - r_ledge) + 0.5))

    # top bar key: bracket hung from the wall carrying a 12×12 tactile switch, slot through the wall
    kz0, kz1 = KEY_ZC - KEY_D / 2, KEY_ZC + KEY_D / 2
    y0 = Y_FLOOR - 2.0
    hold = (cq.Workplane("XY").workplane(offset=kz0 - 1.5).center(0, (y0 + R_OUT) / 2)
            .rect(SWITCH_W + 6.4, R_OUT - y0).extrude(KEY_D + 3 + 16))
    hold = hold.cut(_halfspace((0, y0, kz1 + 1.5), (0, -S45, S45)))        # 45° underside towards the back
    b = b.union(hold.intersect(envelope))
    b = b.cut(cq.Workplane("XY").workplane(offset=KEY_ZC - SWITCH_W / 2 - 0.15).center(0, Y_FLOOR + 10)
              .rect(SWITCH_W + 0.3, 20).extrude(SWITCH_W + 0.3))                         # switch pocket
    for dz in (-2.5, 2.5):                                                               # leg / wire slots
        b = b.cut(cq.Workplane("XY").workplane(offset=KEY_ZC + dz - 0.8).center(0, Y_FLOOR - 1)
                  .rect(SWITCH_W + 1.6, 4).extrude(1.6))
    b = b.cut(_rrect_xz(KEY_W + 2 * FIT_CLR, KEY_D + 2 * FIT_CLR, 3.0, Y_FLOOR + SWITCH_H, 30, KEY_ZC))

    # back (rear view, left→right): SET · MODE · REV · FWD, 12/24 pin, speaker grille, vents, cable slot, labels
    xs = [(-1.5 + i) * REAR_BTN_PITCH for i in range(4)]
    back_wp = lambda: cq.Workplane("XY").workplane(offset=L_BODY - WALL - 1)
    b = b.cut(back_wp().pushPoints([(x, REAR_BTN_Y) for x in xs]).circle(REAR_BTN_D / 2).extrude(WALL + 2))
    b = b.cut(back_wp().center(*PIN_XY).circle(1.1).extrude(WALL + 2))
    b = b.union(cq.Workplane("XY").workplane(offset=L_BODY - WALL - 4).center(*PIN_XY).rect(9.4, 9.4)
                .rect(6.3, 6.3).extrude(4))                                            # 6×6 tactile pocket
    pts, pitch = [], 3.6
    for j in range(-6, 7):
        for i in range(-6, 7):
            x, y = i * pitch + (pitch / 2 if j % 2 else 0), j * pitch * 0.866
            if x * x + y * y < (SPEAKER_D / 2 - 3) ** 2:
                pts.append((x, y + SPEAKER_Y))
    b = b.cut(back_wp().pushPoints(pts).circle(1.15).extrude(WALL + 2))
    zr = L_BODY - WALL - 4
    spk = cq.Workplane("XY").workplane(offset=zr).center(0, SPEAKER_Y).circle(SPEAKER_D / 2 + 2.2) \
        .circle(SPEAKER_D / 2 + 0.3).extrude(4)
    for k in range(6):                                                                 # crush ribs grip the speaker
        a = math.radians(30 + 60 * k)
        spk = spk.union(cq.Workplane("XY").workplane(offset=zr)
                        .center((SPEAKER_D / 2 + 0.3) * math.cos(a), SPEAKER_Y + (SPEAKER_D / 2 + 0.3) * math.sin(a))
                        .circle(0.6).extrude(4))
    b = b.union(spk)
    for k in range(-2, 3):
        b = b.cut(back_wp().center(k * 9.0, 47).slot2D(10, 3.2, 90).extrude(WALL + 2))
    b = b.cut(back_wp().center(0, -48).slot2D(13, 7.5, 0).extrude(WALL + 2))           # USB-C cable
    lab = lambda txt, x, y, s: (cq.Workplane("XY").workplane(offset=L_BODY - 0.6).center(x, y)
                                .text(txt, s, 0.7, kind="bold", halign="center", valign="center"))
    for txt, x in zip(("SET", "MODE", "REV", "FWD"), xs):
        b = b.cut(lab(txt, x, REAR_BTN_Y + 11, 4.2))
    b = b.cut(lab("12/24", PIN_XY[0], PIN_XY[1] + 6.5, 3.0))
    b = b.cut(lab("SELENE  ·  LUNAR ALARM", 0, -32, 4.0))
    return b


def key() -> cq.Workplane:
    """GMQ bar key, clock coords. Snaps in from outside: its end walls are the snap tongues."""
    y_top, y_cap = R_OUT + KEY_RISE, R_OUT + 1.5
    w, d = KEY_W, KEY_D
    cap = _rrect_xz(w, d, 3.0, y_cap, y_top - y_cap, KEY_ZC).faces(">Y").edges().chamfer(1.2)
    y_wall_in = math.sqrt(R_IN ** 2 - (w / 2 + FIT_CLR) ** 2)        # wall underside at the slot ends
    y_tip = y_wall_in - 1.6
    skirt = _rrect_xz(w, d, 3.0, y_tip, y_cap - y_tip + 0.01, KEY_ZC).cut(
        _rrect_xz(w - 2.4, d - 2.4, 1.8, y_tip - 0.1, y_cap - y_tip + 0.2, KEY_ZC))
    for sx in (-1, 1):
        for sz in (-1, 1):            # slits free each end wall into a tongue
            skirt = skirt.cut(cq.Workplane("XY").workplane(offset=KEY_ZC + sz * (d / 2 - 0.6) - 0.8)
                              .center(sx * (w / 2 - 4.2), (y_tip + y_cap) / 2).rect(0.8, y_cap - y_tip + 0.2)
                              .extrude(1.6))
        prof = [(sx * (w / 2 - 0.1), y_wall_in - 0.1), (sx * (w / 2 + 0.7), y_wall_in - 0.1),
                (sx * (w / 2 + 0.7), y_wall_in - 0.5), (sx * (w / 2 - 0.1), y_tip)]
        skirt = skirt.union(cq.Workplane("XY").workplane(offset=KEY_ZC - (d / 2 - 2.2)).polyline(prof).close()
                            .extrude(d - 4.4))                                             # barb: flat catch, 45° lead-in
    y_sw = Y_FLOOR + SWITCH_H
    stem = cq.Workplane("XY").workplane(offset=KEY_ZC - 3).center(0, (y_sw + y_cap) / 2).rect(6, y_cap - y_sw + 0.01) \
        .extrude(6)
    return cap.union(skirt).union(stem)


def fit_test_body() -> cq.Workplane:
    """Front of the body only: bezel thread, display bore and ledge. Print with the bezel and seat ring first."""
    return body().intersect(cq.Workplane("XY").workplane(offset=Z_SPIGOT - 1).circle(R_OUT + 1)
                            .extrude(Z_LEDGE + 9 - (Z_SPIGOT - 1)))


def ref_lens(edge=None) -> cq.Workplane:
    """The crystal itself, in clock coordinates (reference only, not printed)."""
    edge = edge or LENS_EDGE
    g = _G[edge]
    p, za, a, n = g["p"], g["z_apex"], LENS_D / 2, 48
    front = [(a * i / n, za + p["outer"](a * i / n)) for i in range(n + 1)]
    if edge == "plane":
        rb = math.sqrt(p["Ri"] ** 2 - (p["Ro"] - LENS_H) ** 2)
        back = [(a, za + LENS_H), (rb, za + LENS_H)] + [(rb * i / n, za + p["inner"](rb * i / n)) for i in range(n, -1, -1)]
    else:
        rb = p["r_max"]
        back = [(rb * i / n, za + p["inner"](rb * i / n)) for i in range(n, -1, -1)]
    pts = []
    for q in front + back:
        if not pts or math.dist(q, pts[-1]) > 1e-6:
            pts.append(q)
    return cq.Workplane("XZ").polyline(pts).close().revolve(360, (0, 0, 0), (0, 1, 0))


def check(verbose=True):
    """Clearance and stack report for every rim finish at ±FIT_CLR. Raises if anything collides."""
    ok, rows = True, []
    cone_at_edge = Z_AP + (LENS_D / 2 - R_AP) * math.tan(math.radians(SEAT_ANGLE))
    for edge in EDGES:
        g = _G[edge]
        p = g["p"]
        for tol in (-FIT_CLR, 0.0, FIT_CLR):
            z_rib = g["z_rib"] + tol
            comp = FOAM_T - (Z_DISP - (z_rib + SR_H))                       # foam compression, bezel home
            c_edge = g["outer"](LENS_D / 2) - cone_at_edge                  # glass edge ↔ seat cone
            c_ring = min(u - (g["back"](min(r + 0.3, p["r_max"], LENS_D / 2)) - g["z_rib"]) for r, u in SEAT_TOP)
            c_flange = (z_rib + U_FLANGE) - Z_POCKET                        # seat-ring flange ↔ bezel
            rows.append((edge, tol, p["Ro"], z_rib, comp, c_edge, c_ring, c_flange))
            if not (0.2 <= comp <= 0.85) or min(c_edge, c_ring, c_flange) < 0.15:
                ok = False
    walls = []                                                               # bezel wall through the front roll
    for i in range(int(Z_POCKET * 10), int(SEAM * 10) + 1):
        z = i / 10
        r_in = SR_OUT + FIT_CLR if z < Z_SPIGOT - FIT_CLR - 0.1 else (BZ_THREAD_MAJ if z >= Z_THREAD0 else BZ_THREAD_MIN)
        walls.append((roll_r(z) - r_in, z))
    w_min = min(walls)
    if w_min[0] < 1.4:
        ok = False
    if verbose:
        print(f"crystal Ø{LENS_D} t{LENS_T} H{LENS_H} · lip contact z={Z_AP:.2f} @ r{R_AP} · rib @ r{RIB_IN}–{RIB_OUT} "
              f"nominal z={Z_RIB_NOM:.2f} · seat ring {SR_H:.2f} tall · display face z={Z_DISP:.2f} · "
              f"ledge z={Z_LEDGE:.2f} · seam z={SEAM}")
        print("edge   tol   Ro(mm) rib-z  foam-comp  edge↔cone  ring↔glass  flange↔bezel")
        for r in rows:
            print(f"{r[0]:6s} {r[1]:+.1f} {r[2]:7.1f} {r[3]:6.2f} {r[4]:9.2f} {r[5]:10.2f} {r[6]:11.2f} {r[7]:12.2f}")
        print(f"thinnest bezel wall {w_min[0]:.2f} mm at z={w_min[1]:.1f} · dome apex {-_G[LENS_EDGE]['z_apex']:.1f} mm "
              f"proud of the bezel · body Ø{2 * R_OUT:.0f} × {L_BODY:.0f} mm, foot {FOOT_W:.0f} mm wide")
    if not ok:
        raise SystemExit("crystal stack: clearance or foam compression out of range, see table")
    return rows


def _flip(wp, z_max):
    """Turn a clock-coords part over (180° about X) so its rearmost face lands on z = 0."""
    return wp.rotate((0, 0, 0), (1, 0, 0), 180).translate((0, 0, z_max))


def _key_print():
    k = key().rotate((0, 0, 0), (1, 0, 0), -90)      # top face (+Y) down onto the bed
    bb = k.val().BoundingBox()
    return k.translate((-bb.center.x, -bb.center.y, -bb.zmin))


PARTS = {                                            # print poses
    "bezel": bezel,                                                   # face down
    "body": lambda: _flip(body(), L_BODY),                            # back down
    "seat_ring": lambda: _flip(seat_ring(), Z_RIB_NOM + SR_H),        # foam side down, rib up
    "key": _key_print,                                                # top down
    "fit_test_body": lambda: _flip(fit_test_body(), Z_LEDGE + 9),
}


def main():
    check()
    if "--check" in sys.argv:
        return
    OUT.mkdir(exist_ok=True)
    for name, fn in PARTS.items():
        part = fn()
        cq.exporters.export(part, str(OUT / f"{name}.step"))
        cq.exporters.export(part, str(OUT / f"{name}.stl"), tolerance=0.02, angularTolerance=0.12)
        try:
            cq.exporters.export(part, str(OUT / f"{name}.3mf"), tolerance=0.02, angularTolerance=0.12)
        except Exception as e:  # 3MF needs a recent CadQuery
            print("3mf skipped:", e)
        bb = part.val().BoundingBox()
        print(f"{name:14s} {bb.xlen:6.1f} x {bb.ylen:6.1f} x {bb.zlen:6.1f} mm  volume {part.val().Volume()/1000:6.1f} cm³")
    cq.exporters.export(ref_lens(), str(OUT / "ref_crystal.step"))   # for CAD/assembly views; not printed


if __name__ == "__main__":
    main()
