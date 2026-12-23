import argparse
from pathlib import Path
import cadquery as cq
from map_generator import generate_map, generate_legend, DEFAULT_UNIT_MM_FACTOR
import json
from tqdm import tqdm

OUTPUT_DIR = Path(__file__).parent / "output"
OUTPUT_DIR.mkdir(exist_ok=True)

parser = argparse.ArgumentParser(
    epilog="Example: main.py map.json --delta-minus 20 --delta-plus 30 --step 10"
)
parser.add_argument("files", nargs="+", type=Path, help="map JSON files")
parser.add_argument(
    "--delta-minus", type=float, default=0.0, metavar="PCT",
    help="also generate scales down to PCT %% below the map's mmPerUnit",
)
parser.add_argument(
    "--delta-plus", type=float, default=0.0, metavar="PCT",
    help="also generate scales up to PCT %% above the map's mmPerUnit",
)
parser.add_argument(
    "--step", type=float, default=5.0, metavar="PCT",
    help="step between generated scales in %% of the map's mmPerUnit (default: 5)",
)
args = parser.parse_args()
if args.step <= 0:
    parser.error("--step must be positive")
if args.delta_minus < 0 or args.delta_plus < 0:
    parser.error("--delta-minus and --delta-plus must not be negative")
if args.delta_minus >= 100:
    parser.error("--delta-minus must be below 100 %")


def scale_variants(base: float) -> list[float]:
    """base * (1 - delta_minus%) ... base * (1 + delta_plus%) in steps of step%,
    always including base. Rounded to 0.01 mm per metre."""
    percents = {0.0}
    n = 1
    while n * args.step <= args.delta_minus + 1e-9:
        percents.add(-n * args.step)
        n += 1
    n = 1
    while n * args.step <= args.delta_plus + 1e-9:
        percents.add(n * args.step)
        n += 1
    return sorted(round(base * (1 + p / 100), 2) for p in percents)


room_list = [(Path(arg).stem, Path(arg).resolve()) for arg in args.files]

print(f"Total rooms to generate: {len(room_list)}")
legend_type_count = {
    (False, False): 0,
    (True, False): 0,
    (False, True): 0,
    (True, True): 0,
}

png_render_options = {
    "width": 1500,
    "height": 1500,
    "color_theme": "default",
    "view": "top",
    "zoom": 1.0,
    "edge_width": 0,
}

jobs = []
for room_name, room_path in room_list:
    with open(room_path, "r") as f:
        room_data = json.load(f)
    base = room_data.get("mmPerUnit", DEFAULT_UNIT_MM_FACTOR)
    for scale in scale_variants(base):
        jobs.append((room_name, room_data, scale, scale == round(base, 2)))

for room_name, room_data, scale, is_base in tqdm(jobs):
    assembly, has_steps, has_urinal = generate_map(room_data, scale)
    if is_base:
        legend_type_count[(has_steps, has_urinal)] += 1
    # the map's own scale keeps the plain name, variants get the scale appended
    name = room_name if is_base else f"{room_name}_{scale:g}mm"
    assembly.export(str(OUTPUT_DIR / f"{name}.stl"), "STL")
    export_png = OUTPUT_DIR / f"{name}.png"
    assembly.exportPNG(file_path=export_png.as_posix(), options=png_render_options)

print("Legend type counts:")
for (has_steps, has_urinal), count in legend_type_count.items():
    print(f"  Steps: {has_steps}, Urinal: {has_urinal} => {count}")

print("Generting legends")
steps_false_urinal_false = generate_legend(False, False)
steps_false_urinal_true = generate_legend(False, True)
steps_true_urinal_false = generate_legend(True, False)
steps_true_urinal_true = generate_legend(True, True)
steps_false_urinal_false.export(
    str(OUTPUT_DIR / "legend_stepsFalse_urinalFalse.stl"), "STL"
)
steps_false_urinal_true.export(
    str(OUTPUT_DIR / "legend_stepsFalse_urinalTrue.stl"), "STL"
)
steps_true_urinal_false.export(
    str(OUTPUT_DIR / "legend_stepsTrue_urinalFalse.stl"), "STL"
)
steps_true_urinal_true.export(
    str(OUTPUT_DIR / "legend_stepsTrue_urinalTrue.stl"), "STL"
)
png_render_options = {
    "width": 800,
    "height": 800,
    "color_theme": "default",
    "view": "top",
    "zoom": 1.0,
    "edge_width": 0,
}
export_png = OUTPUT_DIR / f"legend_stepsFalse_urinalFalse.png"
steps_false_urinal_false.exportPNG(
    file_path=export_png.as_posix(), options=png_render_options
)
export_png = OUTPUT_DIR / f"legend_stepsFalse_urinalTrue.png"
steps_false_urinal_true.exportPNG(
    file_path=export_png.as_posix(), options=png_render_options
)
export_png = OUTPUT_DIR / f"legend_stepsTrue_urinalFalse.png"
steps_true_urinal_false.exportPNG(
    file_path=export_png.as_posix(), options=png_render_options
)
export_png = OUTPUT_DIR / f"legend_stepsTrue_urinalTrue.png"
steps_true_urinal_true.exportPNG(
    file_path=export_png.as_posix(), options=png_render_options
)
