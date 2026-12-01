# Building the Selene clock

A round desk alarm clock shaped after the Casio GMQ-100: Waveshare ESP32-P4 4" round touch panel, ESPHome firmware,
a domed glass crystal and four printed parts. No screws, no inserts, no tools. Expect one evening of printing and
under an hour of assembly.

See it go together in 3D first: **[interactive assembly viewer](https://au12.github.io/Selene/assembly/)** (explode the
parts, step through the build, cut a section through the crystal stack).

## Bill of materials

| # | Part | Qty | Notes | ~Cost |
|---|---|---|---|---|
| 1 | **Waveshare ESP32-P4-WIFI6-Touch-LCD-4C** (SKU 31522) | 1 | 4" round IPS 720×720, touch, Wi-Fi 6, codec + amp; ships with a speaker and cables | $75 |
| 2 | 12 mm momentary push button, panel mount (flat metal or plastic) | 4 | SET · MODE · REV · FWD | $8 / 5-pack |
| 3 | 12×12 mm tactile switch, **5 mm total height** (low-profile, no stem) | 1 | LIGHT / SNOOZE, under the bar key | <$1 |
| 4 | 6×6 mm tactile switch | 1 | 12/24 pin switch behind the back | <$1 |
| 5 | Female Dupont jumpers (2.54 mm), ~15 cm | 8 | buttons → 40-pin header (or a 2×20 IDC socket + ribbon) | $5 |
| 6 | Adhesive foam strip, 1.5 mm thick, ~5 mm wide | 0.4 m | around the front of the display glass rim, under the seat ring: the stack's only spring | $5 |
| 7 | USB-C cable (right-angle plug recommended) + 5 V / 2 A supply | 1 | | $8 |
| 8 | **Domed clock crystal, Ø109.5 mm (4 5/16")**, ≈1.6 mm glass, ≈13.5 mm overall height | 1 | held between the bezel and the seat ring: no glue, no screws | $10–15 |
| 9 | Felt or silicone pads | 2–4 | under the foot (optional) | |
| — | Speaker | — | use the one in the box (8 Ω 2 W, PH2.0), or any Ø28–40 mm 8 Ω 1–2 W | |
| — | Filament | ~220 g | matte black for the GMQ look, or silk champagne; PETG or PLA | |

Optional: an anti-glare matte screen protector cut to Ø126 mm, which makes the panel look like a printed dial.

Using a different crystal? Enter its diameter, rim thickness and overall height (lying dome-down on the desk, apex to
top of rim) in the **measure me** block and run `python selene_enclosure.py --check`: it prints the clearance of every
contact for all three common rim finishes (flat, ground-to-diameter, square-to-dome) and refuses to export if anything
collides. The model re-derives the seat ring, display position and ledge from those three numbers.

## Printing

All parts are exported in their print pose and need no supports. 0.2 mm layers, 3 walls, 15–20 % gyroid unless noted.

| Part | Orientation | Notes |
|---|---|---|
| `fit_test_body` | as exported (spigot up) | **Print first** (~40 min) together with `bezel` and `seat_ring`: the front of the body with the bezel thread, display bore and ledge. The bezel should spin on by hand and stop flush at the seam, the display should drop onto the ledge with ≈0.3 mm play, and with crystal + seat ring + foam in place the bezel should get firm over its last quarter turn. All printed fits use `FIT_CLR` = 0.2 mm; raise it if the thread binds. |
| `bezel` | face down | The front roll starts with a 45° chamfer so it leaves the bed cleanly. 4 walls. |
| `body` | back down | The foot, back, speaker ring and key bracket print in place. The key slot's roof is a 36 mm bridge. Labels are debossed on the bed side; 0.12–0.16 mm first layers resolve them. |
| `seat_ring` | foam side down, rib up | 100 % infill. The rib is the last layers: keep it clean (no ironing needed). |
| `key` | top down | PETG preferred: its end walls are the snap tongues. |

If the fit test is off, edit the **measure me** block at the top of `enclosure/selene_enclosure.py`
(`GLASS_D`, `RIM_T`, `PANEL_FRAME_D`, `FOAM_T`, the crystal's three numbers) and run `make enclosure`
(or `python selene_enclosure.py`). Everything else follows from those values.

## Wiring

![Button wiring](wiring.svg)

| Function | GPIO | Header label | Watch button |
|---|---|---|---|
| SET / ADJUST | GPIO20 | `20` | B |
| MODE | GPIO21 | `21` | C |
| REV | GPIO22 | `22` | D |
| FWD | GPIO28 | `28` | A |
| LIGHT / SNOOZE | GPIO29 | `29` | L |
| 12/24 pin | GPIO30 | `30` | toggles 24 h |
| common | GND | any `GND` | |

Each button connects its GPIO to GND; the firmware enables the internal pull-ups and debounces (15 ms).
Avoid GPIO34–38 (strapping) and 24/25 (USB) if you re-map anything.

On-board, for reference: I²C SDA 7 / SCL 8 (touch 0x5D, ES8311 0x18), I²S MCLK 13 · BCLK 12 · WS 10 · DOUT 9,
amplifier enable 53, backlight PWM 26, LCD reset 27, ESP32-C6 SDIO 14–19 + reset 54.

## Assembly

Everything goes in from the front, in this order; the bezel goes on last.

1. **Flash first** (it's easier with the board on the bench): see *Firmware* below.
2. **Back hardware.** Reach in through the front: fit the four 12 mm buttons in the back (rear view, left→right:
   SET · MODE · REV · FWD; nuts inside), press the speaker into its ring (crush ribs hold it), and press the 6×6 tactile
   into the pocket behind the 12/24 pinhole.
3. **Top key.** Solder two leads to the 12×12 switch, feed them through the slots in the bracket floor and press the
   switch into its pocket. Push the bar key into its slot from outside until both ends click.
4. **Wire** per the table above with Dupont jumpers, daisy-chaining one GND lead across all switches. Plug the speaker
   into `SPK`, and route the USB-C cable in through the slot at the bottom of the back.
5. **Display.** Stick the foam strip around the front of the glass rim (r 57–62 mm, outside the picture), then lay the
   panel face-up on the ledge with its flex cable in the notch at the bottom.
6. **Seat ring**, rib up, onto the foam.
7. **Crystal.** Clean both faces and set it on the rib, dome up.
8. **Bezel.** Screw it on by hand, about one turn, until it **stops at the seam**. The last quarter turn gets firm
   as the foam squeezes; the stop is the bezel bottoming on the body, so the squeeze, the clamp on the glass and the
   seam are the same every time. To clean inside the crystal later, unscrew the bezel.

## Firmware

```bash
pip install esphome           # 2026.11 or newer
cd firmware
cp secrets.example.yaml secrets.yaml
esphome run selene-clock.yaml # USB-C the first time, OTA afterwards
```

Edit the `substitutions:` block for your time zone, latitude/longitude, default face and rotation. Latitude/longitude
can also be changed later on the clock (**SET** → MODE to LO/LA → REV/FWD) or from Home Assistant.

Using ESPHome Builder in Home Assistant instead: copy `selene-clock.yaml` and `components/` into `/config/esphome/`
(or change the `external_components` source to `github://au12/selene/firmware/components@main`).

### First boot checklist

- **Dashes on the LCD** → waiting for time; it switches to the live display once Home Assistant or SNTP answers.
- **Boot loop right after flashing** → your P4 may be pre-production silicon. The boot log shows `chip revision: v1.x`.
  Add `engineering_sample: true` under `esp32:`.
- **Face is rotated** → set `rotation:` (0/90/180/270). Touch gestures (if enabled) follow automatically.
- **Too bright at night** → *Night brightness* in Home Assistant (default 12 %). *Auto dim at night* switches at civil
  dusk/dawn for your location.
- **No sound** → the amplifier is only enabled while playing. Check the speaker is on `SPK`, then try the *Alarm*
  test (MODE to ALM, hold FWD).

### Using the clock

The buttons follow the web simulator (see the table in the README). Clock-specific behaviour:

- Pressing LIGHT/SNOOZE boosts the backlight for 4 s. While the alarm rings, it snoozes for 5 minutes;
  any other button stops the alarm.
- Faces change from the *Face* select or *Next face* button in Home Assistant.
- Touch is **off by default**, because the domed crystal sits in front of the panel. The *Touchscreen* switch
  (Home Assistant, config section) turns it on: tap = LIGHT/SNOOZE, swipe left/right = change face. While it's off,
  the touch controller isn't polled at all. The setting survives reboots.
- Time and time zone come from the network, so SET opens the location screen directly. GMT is shown read-only
  and follows your time zone, including DST.
- The *Astronomy* select in Home Assistant switches what the face computes: **Modern** (accurate) or **GMW-15
  logic** (Casio's 1989 method, location in whole degrees). It is saved on the clock. The moon/sun sensors published
  to Home Assistant always use the modern engine.
