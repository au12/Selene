"""Selene desk clock enclosure — parametric CadQuery model.

    python selene_enclosure.py            # exports STEP + STL + 3MF for every part into ./out
    python selene_enclosure.py --check    # prints the lens-capture clearance report only

Design: a round "drum" head (front bezel + shell in one piece, printed face-down) carrying a domed glass crystal
(Ø109.5 mm clock glass, 4 5/16") in front of the display, a retainer ring that clamps the display by its glass rim
through a foam gasket, a back cover with four 12 mm panel buttons + 12/24 pinhole + speaker grille + cable notch,
a 16 mm LIGHT/SNOOZE button on top, and a pedestal stand. Display, cover and stand use M3 screws into brass
heat-set inserts; the crystal uses NO glue and NO fasteners:

  * Front: the dome's outer face rests on the sharp edge of the Ø106 front aperture, with a 15° seat behind it. A
    sphere sitting in a circle is self-centring, so the lip alone fixes the crystal radially, and nothing touches
    the glass edge.
  * Back: `lens_ring` threads into the bezel behind the crystal (2-start, 45° flanks, prints without support). Its
    14 spring fingers press the back of the glass rim through pads; a printed stop shelf over each finger tip
    limits travel to LENS_PRELOAD, so "screw it in until it stops" always gives the same, safe clamp force,
    whatever the glass tolerance. The front and back contacts sit almost opposite each other, so the glass
    is squeezed, not bent.
  * The display then drops in behind the ring onto its own shoulder, so it never loads the crystal, and it can
    be removed without disturbing the crystal.

Board: Waveshare ESP32-P4-WIFI6-Touch-LCD-4C (round cover glass Ø126, active area Ø101.5).
!! Measure YOUR module and crystal and adjust the "measure me" values before printing the shell. Print
   `fit_test_ring` first (≈35 min): it carries the crystal seat, the lock-ring thread and the display shoulder.

Coordinates: clock axis = Z (front face at z=0, back at z=+L_BODY), +Y = top of the clock.
Looking at the FRONT (from -Z), +X is the viewer's LEFT. Back-cover features are laid out in
"rear view" coordinates (looking from +Z, +X to the right), which is what you see when wiring.
"""
import math
import sys
from pathlib import Path

import cadquery as cq

# ───────────────────────────── measure me ─────────────────────────────
GLASS_D = 126.0        # display cover-glass outline diameter
ACTIVE_D = 101.5       # visible LCD area diameter
RIM_T = 2.2            # thickness of the module at its outer rim (glass only, if the LCD frame is smaller)
PANEL_FRAME_D = 114.0  # diameter of the LCD frame / anything behind the glass rim (retainer clears this)
FOAM_T = 1.5           # compressed thickness of the foam gasket between retainer and glass

LENS_D = 109.5         # domed crystal: outside diameter (4 5/16" clock glass)
LENS_T = 1.57          # crystal: glass thickness at the rim
LENS_H = 13.51         # crystal: overall height lying dome-down on a flat surface (apex → top of rim)
# How the rim is finished decides where the back of the glass sits. The model is checked against all three and
# the ring's travel covers them all; this only picks the shape drawn for the reference crystal.
LENS_EDGE = "plane"    # "plane" (flat ring in the rim plane) · "cyl" (ground to diameter) · "radial" (square to the dome)

# ───────────────────────────── design parameters ──────────────────────
R_OUT = 73.0           # drum outer radius (Ø146)
WALL = 3.2
COVER_T = 3.2
REBATE = 2.0           # back rebate widening for the cover
INSERT_D = 4.0         # M3 heat-set insert hole (typical 4.0–4.2)
INSERT_L = 5.0
M3_CLEAR = 3.4
TOP_BTN_D = 16.2       # 16 mm momentary push button (LIGHT/SNOOZE)
REAR_BTN_D = 12.2      # 12 mm momentary push buttons
REAR_BTN_PITCH = 24.0
REAR_BTN_Y = -22.0
SPEAKER_D = 40.0       # speaker pocket (the kit speaker or any Ø28–40 mm 8Ω speaker)
SEAT_CLR = 0.5         # radial clearance around the display glass
SEAT_DEPTH = 7.0       # display seat depth behind its shoulder
CAVITY_DEPTH = 46.4    # display ledge → back face (unchanged from the flat-front drum: same room for the board)

# crystal seat (front lip)
AP_D = 106.0           # front aperture = contact circle on the dome (shows the Ø101.5 active area + a thin ring)
LIP_AP = 1.6           # lip thickness at the aperture edge
AP_CHAMFER = 0.6       # 45° chamfer on the front edge of the aperture
SEAT_ANGLE = 15.0      # seat cone behind the contact edge; shallower than the dome so contact stays on the edge
LENS_POCKET_R = 55.8   # bore around the crystal and ring fingers (fingers + FIT_CLR; glass edge has ≥ 1 mm air)

# lock ring (lens_ring) — threads into the bezel behind the crystal
THREAD_P = 2.5         # thread spacing; 2 starts → 5 mm advance per turn
THREAD_STARTS = 2
THREAD_H = 0.9         # thread depth (45° flanks → no supports, either part)
THREAD_CREST = 0.35    # flat on crest and root
FIT_CLR = 0.2          # printed-fit clearance used throughout the crystal capture (well-tuned printer)
THREAD_CLR = FIT_CLR   # radial + axial clearance per thread flank
RING_THREAD_R = 59.6   # ring thread crest radius (Ø119.2)
RING_L = 4.6           # ring height
RING_CYL_IN = 56.3     # ring cylinder inner radius
FINGERS = 14
FINGER_IN = 52.8       # finger inner radius (just hidden behind the aperture lip)
FINGER_OUT = 55.6
PAD_LAND = 54.3        # pads are flat from FINGER_IN to here, then 45° away from the glass
PAD_H = 1.5            # pads stand this far proud of the finger bodies
FINGER_T = 1.4         # finger thickness (PLA ≈ 19 MPa at full preload; PETG/ASA ≈ 11 MPa)
LENS_PRELOAD = 0.75    # finger deflection when the ring is screwed home against its stops (≈ 14 N total)
NOTCHES = 6            # notches in the ring's back for lens_ring_tool
NOTCH_R0 = 56.9        # notch inner radius (the stop shelves end at RING_CYL_IN + 0.3)

R_SEAT = GLASS_D / 2 + SEAT_CLR
R_IN = R_OUT - WALL
R_AP = AP_D / 2
OUT = Path(__file__).parent / "out"


# ───────────────────────────── crystal geometry ───────────────────────
def lens_profiles():
    """Sphere radius and back-of-rim depth for each rim finish, from LENS_D / LENS_T / LENS_H.

    Depths are measured backwards from the dome apex. Returns {edge: dict}."""
    a, t, H = LENS_D / 2, LENS_T, LENS_H

    def solve(f, lo=a + t + 0.5, hi=2000.0):
        for _ in range(200):
            mid = (lo + hi) / 2
            (lo, hi) = (mid, hi) if f(lo) * f(mid) > 0 else (lo, mid)
        return (lo + hi) / 2

    out = {}
    for edge in ("plane", "cyl", "radial"):
        if edge == "plane":           # rim face lies in the rim plane: H is the outer sag
            Ro = (a * a + H * H) / (2 * H)
        elif edge == "cyl":           # cylindrical edge: H reaches the inner edge corner at r = a
            Ro = solve(lambda R: R - math.sqrt((R - t) ** 2 - a * a) - H)
        else:                         # edge square to the glass: inner corner at r = a·Ri/Ro
            Ro = solve(lambda R: R - (R - t) * math.sqrt(1 - (a / R) ** 2) - H)
        Ri = Ro - t
        outer = lambda r, Ro=Ro: Ro - math.sqrt(Ro * Ro - r * r)          # depth of the outer face
        inner = lambda r, Ro=Ro, Ri=Ri: Ro - math.sqrt(Ri * Ri - r * r)   # depth of the inner face
        if edge == "plane":
            r_back = math.sqrt(Ri * Ri - (Ro - H) ** 2)        # inner face meets the rim plane here
            back = lambda r, r_back=r_back, inner=inner: inner(r) if r < r_back else H
            r_max = a
        elif edge == "cyl":
            back, r_max = inner, a
        else:
            back, r_max = inner, a * Ri / Ro
        out[edge] = dict(Ro=Ro, Ri=Ri, outer=outer, inner=inner, back=back, r_back_max=r_max)
    return out


def _lens_z(edge):
    """Bezel-z of the apex and of the back contact (pad land) for one rim finish, crystal resting on the lip."""
    p = lens_profiles()[edge]
    z_apex = Z_AP - p["outer"](R_AP)
    rs = [FINGER_IN + i * (min(PAD_LAND, p["r_back_max"]) - FINGER_IN) / 40 for i in range(41)]
    z_back = z_apex + max(p["back"](r) for r in rs)       # flat pads touch the rearmost point under them
    z_edge_front = z_apex + p["outer"](LENS_D / 2)
    z_edge_back = z_apex + (p["back"](p["r_back_max"]) if edge != "plane" else LENS_H)
    return dict(z_apex=z_apex, z_back=z_back, z_edge_front=z_edge_front, z_edge_back=z_edge_back, p=p)


Z_AP = LIP_AP                                              # contact circle (back edge of the aperture)
Z_SEAT = Z_AP + (LENS_D / 2 + 0.2 - R_AP) * math.tan(math.radians(SEAT_ANGLE))
_ZB = {e: _lens_z(e)["z_back"] for e in ("plane", "cyl", "radial")}
LENS_TOL = FIT_CLR                                         # crystal variation beyond your caliper numbers
Z_REC = min(_ZB.values()) - LENS_TOL - LENS_PRELOAD - FIT_CLR   # ring-clearance face in front of the thread
Z_DISP = max(_ZB.values()) + LENS_TOL - LENS_PRELOAD + RING_L + FIT_CLR   # display shoulder
Z_LEDGE = Z_DISP + SEAT_DEPTH
L_BODY = round(Z_LEDGE + CAVITY_DEPTH, 1)
BEZEL_THREAD_MIN = RING_THREAD_R - THREAD_H + THREAD_CLR   # bezel crest (bore) radius
BEZEL_THREAD_MAJ = RING_THREAD_R + THREAD_CLR


# ───────────────────────────── helpers ────────────────────────────────
def _revolve(pts) -> cq.Workplane:
    """Revolve a closed (r, z) polygon about the clock axis."""
    return cq.Workplane("XZ").polyline(pts).close().revolve(360, (0, 0, 0), (0, 1, 0))


def _helix_band(r_in, r_out, w_in, w_out, z0, length):
    """Helical trapezoid band(s): THREAD_STARTS starts, lead = THREAD_P·starts, from z0 for `length`."""
    lead = THREAD_P * THREAD_STARTS
    prof_pts = [(r_in, -w_in / 2), (r_out, -w_out / 2), (r_out, w_out / 2), (r_in, w_in / 2)]
    band = None
    for k in range(THREAD_STARTS):
        path = cq.Wire.makeHelix(pitch=lead, height=length, radius=r_in)
        prof = cq.Workplane("XZ").polyline(prof_pts).close()
        s = prof.sweep(cq.Workplane().add(path), isFrenet=True)
        s = s.rotate((0, 0, 0), (0, 0, 1), 360.0 / THREAD_STARTS * k).translate((0, 0, z0))
        band = s if band is None else band.union(s)
    return band


def bezel_body() -> cq.Workplane:
    body = cq.Workplane("XY").circle(R_OUT).extrude(L_BODY)
    body = body.faces("<Z").edges().chamfer(1.6)
    # aperture (front chamfer is 45°: prints face-down without support)
    body = body.cut(cq.Workplane("XY").workplane(offset=-1).circle(R_AP).extrude(Z_DISP + 2))
    body = body.cut(_revolve([(R_AP - 0.01, -0.01), (R_AP + AP_CHAMFER, -0.01), (R_AP - 0.01, AP_CHAMFER + 0.01)]))
    # crystal seat: contact edge → 15° cone → pocket; ring clearance in front of the thread; thread bore
    body = body.cut(_revolve([
        (R_AP - 0.5, Z_AP), (R_AP, Z_AP), (LENS_D / 2 + 0.2, Z_SEAT), (LENS_POCKET_R, Z_SEAT),
        (LENS_POCKET_R, Z_REC), (BEZEL_THREAD_MIN, Z_REC), (BEZEL_THREAD_MIN, Z_DISP + 0.01),
        (R_AP - 0.5, Z_DISP + 0.01),
    ]))
    # lock-ring thread grooves (internal), open at the display shoulder so the ring enters from the back
    w_in = THREAD_P - THREAD_CREST
    groove = _helix_band(BEZEL_THREAD_MIN - 0.05, BEZEL_THREAD_MAJ, w_in + 0.05 * 2, THREAD_CREST + 2 * THREAD_CLR,
                         Z_REC - THREAD_P * THREAD_STARTS, Z_DISP - Z_REC + 2 * THREAD_P * THREAD_STARTS)
    groove = groove.intersect(cq.Workplane("XY").workplane(offset=Z_REC).circle(BEZEL_THREAD_MAJ + 1)
                              .extrude(Z_DISP - Z_REC + 0.5))
    body = body.cut(groove)
    body = body.cut(_revolve([(BEZEL_THREAD_MIN - 0.01, Z_DISP + 0.01), (BEZEL_THREAD_MAJ + 0.2, Z_DISP + 0.01),
                              (BEZEL_THREAD_MIN - 0.01, Z_DISP - (BEZEL_THREAD_MAJ + 0.2 - BEZEL_THREAD_MIN))]))
    # display seat and main cavity
    body = body.cut(cq.Workplane("XY").workplane(offset=Z_DISP).circle(R_SEAT).extrude(SEAT_DEPTH))
    body = body.cut(cq.Workplane("XY").workplane(offset=Z_LEDGE).circle(R_IN).extrude(L_BODY))
    # back rebate for the cover
    body = body.cut(cq.Workplane("XY").workplane(offset=L_BODY - COVER_T).circle(R_IN + REBATE).extrude(COVER_T + 1))
    # retainer-ring inserts in the ledge (4x)
    r_ins = (R_SEAT + R_IN) / 2
    body = body.cut(
        cq.Workplane("XY").workplane(offset=Z_LEDGE - INSERT_L)
        .polarArray(r_ins, 45, 360, 4).circle(INSERT_D / 2).extrude(INSERT_L + 0.1)
    )
    # back-cover bosses with inserts (4x at 45° so the bottom cable notch stays clear)
    boss_r = R_IN - 3.0
    boss = (cq.Workplane("XY").workplane(offset=L_BODY - COVER_T - 12)
            .polarArray(boss_r, 45, 360, 4).circle(4.2).extrude(12))
    body = body.union(boss)
    body = body.cut(
        cq.Workplane("XY").workplane(offset=L_BODY - COVER_T - INSERT_L - 1)
        .polarArray(boss_r, 45, 360, 4).circle(INSERT_D / 2).extrude(INSERT_L + 2)
    )
    # top LIGHT/SNOOZE button hole (radial, mid-cavity)
    z_btn = (Z_LEDGE + L_BODY - COVER_T) / 2
    body = body.cut(cq.Workplane("XZ", origin=(0, R_OUT + 1, z_btn)).circle(TOP_BTN_D / 2).extrude(WALL + 3))
    body = body.cut(cq.Workplane("XZ", origin=(0, R_OUT + 0.6, z_btn)).rect(26, 26).extrude(0.9))
    # stand screws through the bottom wall (2x)
    for x in (-22.0, 22.0):
        body = body.cut(cq.Workplane("XZ", origin=(x, -R_OUT + 6, L_BODY * 0.5)).circle(M3_CLEAR / 2).extrude(-10))
    # cable notch at the bottom of the back rim (USB-C)
    body = body.cut(cq.Workplane("XY").workplane(offset=L_BODY - 9).center(0, -R_OUT + 2).rect(18, 10).extrude(10))
    return body


def lens_ring() -> cq.Workplane:
    """Crystal lock ring. Local coords: front (pads) at z=0, print this way up (pads on the bed).

    Each finger is a tangential cantilever: anchored to the threaded cylinder at one end, a pad under its free
    end. The finger body bridges from anchor to pad (≈15 mm bridge), so it prints flat with no support. A shelf
    on the cylinder wall above every finger tip is the travel stop."""
    lead = THREAD_P * THREAD_STARTS
    r_root = RING_THREAD_R - THREAD_H
    cyl = cq.Workplane("XY").circle(r_root).circle(RING_CYL_IN).extrude(RING_L)
    w_root = THREAD_P - THREAD_CREST
    ridge = _helix_band(r_root - 0.05, RING_THREAD_R, w_root + 0.1, THREAD_CREST, -lead, RING_L + 2 * lead)
    # trim to the ring height with a 45° lead-in on the front (the end that enters the bezel first)
    env = _revolve([(r_root - 0.5, 0), (r_root, 0), (RING_THREAD_R + 0.01, THREAD_H + 0.01),
                    (RING_THREAD_R + 0.01, RING_L), (r_root - 0.5, RING_L)])
    ring = cyl.union(ridge.intersect(env))

    r_mid = (FINGER_IN + FINGER_OUT) / 2
    pitch = 360.0 / FINGERS
    a_anchor = math.degrees(4.5 / r_mid)
    a_slot = math.degrees(1.2 / r_mid)
    a_pad = math.degrees(4.0 / r_mid)
    f_lo, f_hi = PAD_H, PAD_H + FINGER_T

    def sector(r0, r1, a0, a1, z0, z1):
        sk = (cq.Sketch().arc((r0 * math.cos(math.radians(a0)), r0 * math.sin(math.radians(a0))),
                              (r0 * math.cos(math.radians((a0 + a1) / 2)), r0 * math.sin(math.radians((a0 + a1) / 2))),
                              (r0 * math.cos(math.radians(a1)), r0 * math.sin(math.radians(a1))))
              .segment((r1 * math.cos(math.radians(a1)), r1 * math.sin(math.radians(a1))))
              .arc((r1 * math.cos(math.radians((a0 + a1) / 2)), r1 * math.sin(math.radians((a0 + a1) / 2))),
                   (r1 * math.cos(math.radians(a0)), r1 * math.sin(math.radians(a0))))
              .close().assemble())
        return cq.Workplane("XY").workplane(offset=z0).placeSketch(sk).extrude(z1 - z0)

    # one finger set at angle 0, then pattern
    a0 = 0.0
    a_f1 = a0 + a_anchor
    a_end = a0 + pitch - a_slot
    anchor = sector(FINGER_IN, RING_CYL_IN + 0.3, a0, a_f1, f_lo, f_hi)
    # 45° gusset under the anchor, outside the glass (prints the anchor's overhang)
    gusset = _revolve([(LENS_D / 2 + 0.45, f_lo), (RING_CYL_IN + 0.3, f_lo),
                       (RING_CYL_IN + 0.3, f_lo - (RING_CYL_IN + 0.3 - LENS_D / 2 - 0.45))])
    gusset = gusset.intersect(sector(FINGER_IN, RING_CYL_IN + 0.3, a0, a_f1, 0, f_lo))
    finger = sector(FINGER_IN, FINGER_OUT, a_f1 - 0.2, a_end, f_lo, f_hi)
    pad = sector(FINGER_IN, FINGER_OUT, a_end - a_pad, a_end, 0, f_lo + 0.01)
    # pad face: flat land to PAD_LAND, then 45° away from the glass
    pad_relief = _revolve([(PAD_LAND, -0.01), (FINGER_OUT + 1, -0.01), (FINGER_OUT + 1, FINGER_OUT + 1 - PAD_LAND)])
    pad = pad.cut(pad_relief)
    # travel stop: shelf over the finger tip, 45° underside; finger's outer top corner lands on it at LENS_PRELOAD
    z_stop = f_hi + LENS_PRELOAD - (RING_CYL_IN - FINGER_OUT)
    shelf = sector(FINGER_OUT - 0.6, RING_CYL_IN + 0.3, a_end - a_pad - 0.5, a_end + 0.3, z_stop, RING_L)
    shelf = shelf.cut(_revolve([(FINGER_OUT - 0.61, z_stop - 0.01), (RING_CYL_IN, z_stop - 0.01),
                                (FINGER_OUT - 0.61, z_stop + RING_CYL_IN - FINGER_OUT + 0.6)]))
    one = anchor.union(gusset).union(finger).union(pad).union(shelf)
    for k in range(FINGERS):
        ring = ring.union(one.rotate((0, 0, 0), (0, 0, 1), pitch * k))
    # tool notches in the back of the cylinder wall only (outside NOTCH_R0, so they never touch a stop shelf)
    for k in range(NOTCHES):
        n = (cq.Workplane("XY").workplane(offset=RING_L - 1.2).center((NOTCH_R0 + RING_THREAD_R + 1) / 2, 0)
             .rect(RING_THREAD_R + 1 - NOTCH_R0, 3.2).extrude(2))
        ring = ring.cut(n.rotate((0, 0, 0), (0, 0, 1), 360.0 / NOTCHES * k + pitch / 2))
    return ring


def lens_ring_tool() -> cq.Workplane:
    """Spanner for lens_ring: reaches in from the open back of the drum. Print handle-down."""
    reach = L_BODY - (Z_DISP - 0.4) + 12          # ring back face → past the drum's back face
    r0, r1 = NOTCH_R0 + 0.2, BEZEL_THREAD_MIN - 0.45
    handle = cq.Workplane("XY").circle(r1).extrude(4).edges().fillet(1.2)
    handle = handle.cut(cq.Workplane("XY").polarArray(r1 * 0.55, 0, 360, 6).circle(9).extrude(4))
    legs = (cq.Workplane("XY").workplane(offset=4).polarArray((r0 + r1) / 2, 0, 360, 3).rect(r1 - r0, 9)
            .extrude(reach - 7))
    band = cq.Workplane("XY").workplane(offset=reach - 3).circle(r1).circle(r0).extrude(3)
    prongs = (cq.Workplane("XY").workplane(offset=reach).polarArray((r0 + r1) / 2, 0, 360, NOTCHES)
              .rect(r1 - r0, 2.8).extrude(1.0))
    return handle.union(legs).union(band).union(prongs)


def retainer_ring() -> cq.Workplane:
    """Clamps the display by its glass rim (foam gasket between) onto its shoulder. Flange bolts to the ledge."""
    nose_l = SEAT_DEPTH - RIM_T - FOAM_T
    flange = cq.Workplane("XY").circle(R_IN - 0.4).circle(PANEL_FRAME_D / 2 + 1.0).extrude(2.6)
    nose = cq.Workplane("XY").workplane(offset=-nose_l).circle(R_SEAT - 0.5).circle(PANEL_FRAME_D / 2 + 1.0).extrude(nose_l)
    ring = flange.union(nose)
    r_ins = (R_SEAT + R_IN) / 2
    ring = ring.cut(cq.Workplane("XY").workplane(offset=-1).polarArray(r_ins, 45, 360, 4).circle(M3_CLEAR / 2).extrude(5))
    # FPC / cable relief at the bottom
    ring = ring.cut(cq.Workplane("XY").workplane(offset=-nose_l - 1).center(0, -(R_SEAT - 4)).rect(36, 14).extrude(nose_l + 4))
    return ring


def back_cover() -> cq.Workplane:
    r = R_IN + REBATE - 0.25
    cov = cq.Workplane("XY").circle(r).extrude(COVER_T)
    cov = cov.edges(">Z").fillet(1.0)
    # screws (countersunk) into the bosses — mirrored because we look at it from the back
    boss_r = R_IN - 3.0
    cov = cov.faces(">Z").workplane().polarArray(boss_r, 45, 360, 4).cskHole(M3_CLEAR, 6.4, 90)
    # rear buttons: SET · MODE · REV · FWD (left→right seen from the back)
    xs = [(-1.5 + i) * REAR_BTN_PITCH for i in range(4)]
    cov = cov.cut(cq.Workplane("XY").pushPoints([(x, REAR_BTN_Y) for x in xs]).circle(REAR_BTN_D / 2).extrude(COVER_T))
    # 12/24 pin hole (6x6 tactile switch glued behind)
    cov = cov.cut(cq.Workplane("XY").center(56, REAR_BTN_Y).circle(1.1).extrude(COVER_T))
    # speaker grille + locating ring
    pts = []
    pitch = 3.6
    for j in range(-6, 7):
        for i in range(-6, 7):
            x = i * pitch + (pitch / 2 if j % 2 else 0)
            y = j * pitch * 0.866
            if x * x + y * y < (SPEAKER_D / 2 - 3) ** 2:
                pts.append((x, y + 24))
    cov = cov.cut(cq.Workplane("XY").pushPoints(pts).circle(1.15).extrude(COVER_T))
    ring = cq.Workplane("XY").workplane(offset=-4).center(0, 24).circle(SPEAKER_D / 2 + 2.2).circle(SPEAKER_D / 2 + 0.4).extrude(4)
    cov = cov.union(ring)
    # vents
    for k in range(-3, 4):
        cov = cov.cut(cq.Workplane("XY").center(k * 9.0, 52).slot2D(16, 3.2, 90).extrude(COVER_T))
    # cable notch (matches the shell)
    cov = cov.cut(cq.Workplane("XY").center(0, -r + 3).rect(18, 8).extrude(COVER_T))
    # labels (debossed 0.6 mm)
    labels = [("SET", xs[0]), ("MODE", xs[1]), ("REV", xs[2]), ("FWD", xs[3])]
    for txt, x in labels:
        cov = cov.cut(cq.Workplane("XY").workplane(offset=COVER_T - 0.6).center(x, REAR_BTN_Y + 11.5)
                      .text(txt, 4.2, 0.7, kind="bold", halign="center", valign="center"))
    cov = cov.cut(cq.Workplane("XY").workplane(offset=COVER_T - 0.6).center(56, REAR_BTN_Y + 6.5)
                  .text("12/24", 3.0, 0.7, kind="bold", halign="center", valign="center"))
    cov = cov.cut(cq.Workplane("XY").workplane(offset=COVER_T - 0.6).center(0, -44)
                  .text("SELENE  ·  LUNAR ALARM", 4.0, 0.7, kind="bold", halign="center", valign="center"))
    return cov


def stand() -> cq.Workplane:
    """Pedestal: trapezoid foot with a saddle that matches the drum."""
    depth = 44.0
    prof = (cq.Workplane("XY").polyline([(-62, 0), (62, 0), (36, 34), (-36, 34)]).close().extrude(depth))
    prof = prof.edges("|Z").fillet(4.0)
    # saddle: cut by the drum cylinder (axis along Z of the part = clock axis)
    drum = cq.Workplane("XY").workplane(offset=-1).center(0, 34 + R_OUT - 12).circle(R_OUT + 0.3).extrude(depth + 2)
    st = prof.cut(drum)
    st = st.faces("<Y").edges().chamfer(1.2)
    # inserts for the two drum screws (vertical, from the saddle)
    for x in (-22.0, 22.0):
        y_top = 34 + R_OUT - 12 - (R_OUT ** 2 - x ** 2) ** 0.5
        st = st.cut(cq.Workplane("XZ", origin=(x, y_top + 0.5, depth / 2)).circle(INSERT_D / 2).extrude(INSERT_L + 0.5))
    # felt pad recesses
    st = st.cut(cq.Workplane("XZ", origin=(0, 0, 0)).pushPoints([(-45, depth / 2), (45, depth / 2)]).rect(16, 30).extrude(-0.8))
    return st


def fit_test_ring() -> cq.Workplane:
    """Front lip + crystal seat + lock-ring thread + display shoulder: print first, check crystal, ring and display."""
    return bezel_body().intersect(cq.Workplane("XY").circle(R_OUT + 1).extrude(Z_DISP + 2.5))


def ref_lens(edge=None) -> cq.Workplane:
    """The crystal itself, in clock coordinates (reference only, not printed)."""
    edge = edge or LENS_EDGE
    z = _lens_z(edge)
    p, za, a = z["p"], z["z_apex"], LENS_D / 2
    n = 48
    front = [(a * i / n, za + p["outer"](a * i / n)) for i in range(n + 1)]
    if edge == "plane":
        rb = math.sqrt(p["Ri"] ** 2 - (p["Ro"] - LENS_H) ** 2)
        back = [(a, za + LENS_H), (rb, za + LENS_H)] + [(rb * i / n, za + p["inner"](rb * i / n)) for i in range(n, -1, -1)]
    else:
        rb = p["r_back_max"]
        back = [(rb * i / n, za + p["inner"](rb * i / n)) for i in range(n, -1, -1)]
    pts = []
    for q in front + back:                       # drop coincident neighbours (plane rim meets both faces)
        if not pts or math.dist(q, pts[-1]) > 1e-6:
            pts.append(q)
    return (cq.Workplane("XZ").polyline(pts).close().revolve(360, (0, 0, 0), (0, 1, 0)))


def check(verbose=True):
    """Clearance report for the crystal capture, for every rim finish. Raises if anything collides."""
    rows, ok = [], True
    for edge in ("plane", "cyl", "radial"):
        z = _lens_z(edge)
        p = z["p"]
        for tol in (-LENS_TOL, 0.0, LENS_TOL):
            zb = z["z_back"] + tol
            ring_front = zb - LENS_PRELOAD                        # ring screwed home against its stops
            # 1) ring cylinder vs ring-clearance face in front of the thread
            c_rec = ring_front - Z_REC
            # 2) ring back vs display shoulder
            c_disp = Z_DISP - (ring_front + RING_L)
            # 3) finger body / anchor underside vs the back of the glass (glass may sit 0.4 off-centre in the ring)
            c_body = min(ring_front + PAD_H - (z["z_apex"] + p["back"](r) + tol)
                         for r in [FINGER_IN + i * (min(p["r_back_max"], LENS_D / 2) - FINGER_IN) / 30 for i in range(31)])
            # 4) glass outer edge vs the seat cone (nothing may touch the edge)
            cone_at_edge = Z_AP + (LENS_D / 2 - R_AP) * math.tan(math.radians(SEAT_ANGLE))
            c_edge = z["z_edge_front"] - cone_at_edge
            # 5) pad 45° relief vs glass back beyond the land: never negative, reported at the rim's rear corner
            pad_front = zb                                         # pads stay on the glass; fingers deflect
            relief = lambda r: pad_front + max(0.0, r - PAD_LAND) - (z["z_apex"] + p["back"](min(r, p["r_back_max"])) + tol)
            r_corner = p["r_back_max"] if edge != "plane" else LENS_D / 2
            if min(relief(PAD_LAND + i * (LENS_D / 2 + 0.4 - PAD_LAND) / 40) for i in range(41)) < -1e-6:
                ok = False
            c_relief = relief(r_corner + 0.4) if r_corner > PAD_LAND else relief(PAD_LAND + 0.4)
            row = (edge, tol, p["Ro"], zb, c_rec, c_disp, c_body, c_edge, c_relief)
            rows.append(row)
            if min(c_rec, c_disp, c_body, c_edge, c_relief) < 0.05:
                ok = False
    if verbose:
        print(f"crystal Ø{LENS_D} t{LENS_T} H{LENS_H}: lip contact z={Z_AP:.2f}  ring stop face z={Z_REC:.2f}  "
              f"display shoulder z={Z_DISP:.2f}  ledge z={Z_LEDGE:.2f}  drum depth {L_BODY}")
        print("edge   tol   Ro(mm) back-z  ring↔lip  ring↔disp  body↔glass  edge↔cone  relief↔glass")
        for r in rows:
            print(f"{r[0]:6s} {r[1]:+.1f} {r[2]:7.1f} {r[3]:6.2f} {r[4]:8.2f} {r[5]:9.2f} {r[6]:10.2f} {r[7]:10.2f} {r[8]:11.2f}")
        apex = _lens_z(LENS_EDGE)["z_apex"]
        print(f"dome apex stands {-apex:.1f} mm proud of the front face; display face is {Z_DISP:.1f} mm behind it")
    if not ok:
        raise SystemExit("lens capture: clearance below 0.05 mm, see table")
    return rows


PARTS = {
    "bezel_body": bezel_body,
    "lens_ring": lens_ring,
    "lens_ring_tool": lens_ring_tool,
    "retainer_ring": retainer_ring,
    "back_cover": back_cover,
    "stand": stand,
    "fit_test_ring": fit_test_ring,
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
