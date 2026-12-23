# Note

This is not useable by the general public. I will get it in a better state during the next year. Also see the [corresponding issue ticket](/../../issues/1).

~David

# Purpose


![Screenshot showing an editor for a floor plan of a toilet room](/docs/screenshot.png)

This gets you a tactile map like in this image:

![Photo of a tactile map of the same room](/docs/photo.jpg)

This shoftware allows for the efficient creation of tactile indoor maps. It enabled the creation of 41 tactile maps for toilets of the [Congress Center Hamburg (CCH)](https://www.cch.de/en/). This was done for [39C3](https://de.wikipedia.org/wiki/Chaos_Communication_Congress).

All public toilets were equipped with a tactile map for orientation.

# Editor usage

Start with **New empty map**, or open a CAD/DXF file (needs the Python server in `server/`) or a saved `map.json`.

The CAD import has some tools for cleaning up, but they are in a very buggy state. You might want to start from scratch and use an existing plan as a background layer for a more stable experience.

| Tool (key) | What it does |
| --- | --- |
| Select / Move (V) | Click a wall, vertex or symbol to edit its coordinates in the side panel. Drag to move (Shift: horizontal / vertical only, Alt: ignore snapping, and for vertices: detach from connected walls). Double-click a wall to insert a vertex. Arrow keys nudge, Delete removes. |
| Draw Wall (W) | Click points; click the first point to close the shape, double-click / Enter to finish an open wall. Points can also be typed in (absolute or relative). |
| Add Symbol (S) | Toilet, urinal, sink, (secondary) entry (keys 1–4, R rotates). Near a wall, symbols snap onto it and face away from it. |
| Add Entry (E) | Add the primary entry by selecting two wall vertices. Entry is placed in the middle. The map is reoriented, so that the entry is on the bottom of the map. |
| Background (B) | Load a PDF, SVG, PNG or JPEG to trace over. Move it by dragging or typing X/Y/W/H, set the drawing scale (PDF), or calibrate with two points of known distance. Saved in `map.json`, never exported. |

Undo / Redo: Ctrl+Z / Ctrl+Shift+Z. F fits the view.

# Some design notes

Create one primary entry with the tool 'Add Entry'.
The map is rotated, so that this entry is on the bottom. When printing the map, place it at the entry, so that the POV of the person using the map aligns.

You must set a scaling for the map.
If possible select a uniform scaling for a venue.
When targeting a specific printing bed size from your largest map, remember the rotation along the entrance might change the dimensions.

# Some tips on getting started

The workflow still requires some "intuition" to getting used to and sometimes you need to use the tools somewhat creatively to substitute missing functionality.
For example: you might experience issues to get nice perpendicular walls.
This can be mititgated in the following way. You can use these instructions as a mini tutorial to get started.

1. Start a new empty map and add the background layer.
2. Draw only the wall of the main entry. Use two points, left and right. Even when this draws the wall where the entry is.
3. Place the main entry and select the two vertices created previously. This rotates the view, so that you have a horizontal line at the bottom.
4. Switch to 'Select / Move' and delete the entry symbol. 
5. Place walls starting from the left bottom, move along the outer room perimieter until you finish at the existing node on the right bottom. Your newly created walls might be misaligned now.
6. Fix this by selecting 'CAD import tools' -> 'Move Point'. Select the point you want to move first, then the point of reference. In the box on the top right you set along which axis it is moved. If 'Both' is selected, The points will be placed ontop of each other.

In a similiar fashion add all inner walls. Fix the bottom wall without obstructing the entrance. Use the 'Add Entry' tool too finally add the entrance at the correct position. 'SaveJson' allows to save the map for reopening in the editor. Select 'Preview' to get the SVG for printing.

# Installation

```
npm install .
npm run start # or npm run build
```

The static web files for hosting are put in `dist/`.

# STL export

Converts maps saved in the editor (`SaveJson`) to 3D-printable STL files with a PNG preview:

```
cd server
uv run stl/main.py --delta-minus 20 --delta-plus 30 --step 10 ../in/*.json
```

Output goes to `stl/output/`: one `<name>.stl` / `<name>.png` per map, plus the legend plates.

## “I do not know the JavaScript ecosystem”

No worries.

You need a working node/npm installation.
This project uses the current Node LTS version 24 ‘krypton’.

A common way is to use [’Node Version Manager’ (NVM)](https://github.com/nvm-sh/nvm).
It manages multiple (or just one) installed node versions on your system.
It works as an indirection in your `$PATH` and executes the node version specified by something you selected for the currently active terminal session with `nvm install`.
This reads the `.nvmrc` file in this directory, installs the specified version if not already, and switches to it.

`nvm use` does the same thing, without installing.
You can follow [instructions to automatically run `nvm use`](https://github.com/nvm-sh/nvm?tab=readme-ov-file#deeper-shell-integration) when a `.nvmrc` file exists, if you wish.

You can also just set your global default nodes version via `nvm alias default lts/krypton`.

## “But why not use the node version shipped with my distro / install from website?”

You can do that to some degree.
You can certainly try.
Basically insert [dependency hell](https://en.wikipedia.org/wiki/Dependency_hell) discussion here.
The projects you want to build / execute with node themselves are not part of your systems package management, thus might conflict with their maintainers choices as they are independent of them (and to each other).
Thus, we add an indirection for decoupling.

Other solutions (like containers) exist for this problem, and can be applied if you prefer them.
