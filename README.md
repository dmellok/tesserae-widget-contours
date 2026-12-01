# contours

A full-bleed, **slowly drifting topographic sheet** for
[Tesserae](https://github.com/dmellok/tesserae) e-ink panels. Nested contour
lines of an imaginary terrain, drawn like a fine survey map: a heavier index
contour every fifth line, elevation figures set along the lines, spot heights
on the summits, graticule ticks along the edges and a thin river in the main
valley.

![Contours](screenshots/lg.png)

## Persistent, but alive

The sheet is fully deterministic, with no stored state:

- The **seed** option fixes the country's identity: where the massif and the
  lesser tops stand, how they lean on each other, the line of the main valley
  and its river, the sheet's datum and grid numbers.
- Everything else is a smooth function of **wall-clock time** (served by
  `server.py`, so the sheet follows the render host's clock). Each summit
  wanders round a small beat of its own over one and a half to six hours, swelling and
  settling as it goes, and the finer ground between them shifts over four.

Same seed and same time give the same picture. A different seed is a
different country. A panel that refreshes every few minutes finds the land
moved by a line or so each time.

The composition uses the cell's real shape: an ultra-wide panel shows more of
the country (more tops, a longer valley), a portrait cell gets a valley that
runs the long way, and a small cell gets fewer, wider-spaced lines rather
than a shrunken map.

## Live movement

On a display driven by a browser (Tesserae's live mode, `?live=1`), the same
sheet breathes: the contours slide and reshape at about a pixel a second, the
figures ride along their lines and the spot heights tick up and down with
their summits. It is the still sheet set in motion, with the clock running
continuously and faster (0.5 map-minutes per second), so the `motion` option
sets the pace here too. A data refresh does not make the scene jump.

The height field is evaluated on a coarse grid (a few moving peaks over
prepared noise), the contours are traced through it and stroked as smooth
curves, about sixteen times a second; there is no per-pixel work, which keeps
it light on a small computer. Everywhere else (a frame sent to an e-ink
panel, a preview) the widget is a still. Viewers who ask for reduced motion
get the still as well.

## Palettes

Nine schemes over one country:

`survey` (default, cream paper and sepia lines) · `ocean` (bathymetric blues)
· `forest` · `dusk` · `blueprint` (white on deep blue) · `night` · `ink`
(pure black on white, 1-bit friendly) · `gray` · `bwry` (black/white/red/yellow
tag panels)

`ink` and `bwry` use no greys at all: slightly heavier lines, a double-line
river in `ink`, dot screens instead of tints, no relief shading. On a
monochrome panel `ink` is the one to pick.

## Styles

- `lines` (default): contour lines, index contours heavier
- `bands`: filled hypsometric tints under the lines (dot screens in the
  two-tone palettes)
- `hachures`: rows of short strokes down the slope, heavier where it is
  steeper and absent on the flat, with the index contours kept as form lines

## Options (per cell)

| Option      | Default  | Meaning                                                             |
| ----------- | -------- | ------------------------------------------------------------------- |
| `palette`   | `survey` | One of the nine schemes above.                                      |
| `density`   | `medium` | Contour spacing: `sparse` / `medium` / `dense` (40 / 20 / 10 m interval). |
| `style`     | `lines`  | `lines` / `bands` / `hachures`.                                     |
| `motion`    | `gentle` | Pace: `calm` / `gentle` / `lively`. In live mode it sets how fast the land moves. |
| `seed`      | `""`     | Sheet identity. Same seed = same country.                           |
| `labels`    | `true`   | Elevation figures on the index contours, spot heights, grid numbers. |
| `river`     | `true`   | The river in the main valley.                                       |
| `grid`      | `true`   | Graticule crosses and edge ticks.                                   |
| `gradients` | `true`   | Off = flat paper and flat tints, no relief shading, no grain (for panels that dither gradients badly). |

A `tile` fragment (240×240) is declared for small canvas placements.

## License

AGPL-3.0 — see [LICENSE](LICENSE).
