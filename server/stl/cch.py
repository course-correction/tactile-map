from pathlib import Path
import cadquery as cq
from map_generator import generate_map
import json
from tqdm import tqdm

OUTPUT_DIR = Path(__file__).parent / "output"
OUTPUT_DIR.mkdir(exist_ok=True)

ROOM_LIST = [
    ("01UG_unten_links_damen", "01UG_unten_links_damen.json"),
    ("01UG_unten_links_herren", "01UG_unten_links_herren.json"),
    ("01UG_unten_rechts_damen", "01UG_unten_rechts_damen.json"),
    ("01UG_unten_rechts_herren", "01UG_unten_rechts_herren.json"),
    ("00EG_links_accessible", "00EG_links_beh_wc.json"),
    ("00EG_mitte_wc_herren", "00EG_mitte_wc_herren.json"),
    ("00EG_mitte_accessible", "00EG_mitte_beh_wc.json"),
    ("00EG_mitte_wc_damen", "00EG_mitte_wc_damen.json"),
    # ("00EG_buehne_kuenstler", "00EG_buehne_kuenstler.json"),
    # ?("00EG_links_damen_wc", "00EG_links_damen_wc.json"),
    ("00EG_oben_rechts_accessible_wc", "00EG_oben_rechts_beh_wc.json"),
    ("00EG_oben_rechts_wc_damen_a", "00EG_oben_rechts_wc_damen_a.json"),
    ("00EG_oben_rechts_wc_damen_b", "00EG_oben_rechts_wc_damen_b.json"),
    ("00EG_oben_rechts_wc_herren", "00EG_oben_rechts_wc_herren.json"),
    # ("00EG_oben_rechts_wc_klein", "00EG_oben_rechts_wc_klein.json"),
    ("01OG_links_herren_wc", "01OG_links_herren_wc.json"),
    ("01OG_links_accessible_wc", "01OG_links_beh_wc.json"),
    ("01OG_links_damen_wc", "01OG_links_damen_wc.json"),
    ("01OG_mitte_damen_wc", "01OG_mitte_damen_wc.json"),
    ("01OG_mitte_accessible_wc", "01OG_mitte_beh_wc.json"),
    ("01OG_mitte_herren_wc", "01OG_mitte_herren_wc.json"),
    # ("01OG_mitte_damen_wc_edit", "01OG_mitte_damen_wc_edit.json"),
    # ("01OG_mitte_oben_damen_wc", "01OG_mitte_oben_damen_wc.json"),
    # ("01OG_mitte_oben_herren_wc", "01OG_mitte_oben_herren_wc.json"),
    ("01OG_rechts_damen_wc", "01OG_rechts_damen_wc.json"),
    ("01OG_rechts_accessible_wc", "01OG_rechts_beh_wc.json"),
    ("01OG_rechts_herren_wc", "01OG_rechts_herren_wc.json"),
    # ("01OG_rechts_oben_damen_wc", "01OG_rechts_oben_damen_wc.json"),
    # ("01OG_rechts_oben_herren_wc", "01OG_rechts_oben_herren_wc.json"),
    ("02OG_links_herren_wc", "01OG_links_herren_wc.json"),
    ("02OG_links_accessible_wc", "01OG_links_beh_wc.json"),
    ("02OG_links_damen_wc", "01OG_links_damen_wc.json"),
    ("02OG_mitte_saal_links_damen_wc", "02OG_mitte_saal_links_damen_wc.json"),
    ("02OG_mitte_saal_links_accessible", "02OG_mitte_saal_links_barr_wc.json"),
    ("02OG_mitte_saal_links_herren_wc", "02OG_mitte_saal_links_herren_wc.json"),
    # ("02OG_mitte_saal_links_oben_damen_wc", "02OG_mitte_saal_links_oben_damen_wc.json"),
    # ("02OG_mitte_saal_links_oben_herren_wc", "02OG_mitte_saal_links_oben_herren_wc.json"),
    # ("02OG_mitte_saal_rechts_oben_damen_wc", "02OG_mitte_saal_rechts_oben_damen_wc.json"),
    # ("02OG_mitte_saal_rechts_oben_herren_wc", "02OG_mitte_saal_rechts_oben_herren_wc.json"),
    ("02OG_mitte_saal_unten_damen", "02OG_mitte_saal_unten_rechts_damen.json"),
    ("02OG_mitte_saal_unten_accessible", "02OG_mitte_saal_unten_rechts_barr.json"),
    ("02OG_mitte_saal_unten_herren", "02OG_mitte_saal_unten_rechts_herren.json"),
    ("02OG_rechts_damen_wc", "01OG_rechts_damen_wc.json"),
    ("02OG_rechts_accessible_wc", "01OG_rechts_beh_wc.json"),
    ("02OG_rechts_herren_wc", "01OG_rechts_herren_wc.json"),
    ("03OG_links_damen", "03OG_links_saal_damen.json"),
    ("03OG_links_herren", "03OG_links_saal_herren.json"),
    # ("03OG_oben_damen", "03OG_oben_damen.json"),
    # ("03OG_oben_herren", "03OG_oben_herren.json"),
    # special ("03OG_rechts_damen_wc", "01OG_rechts_damen_wc.json"),
    # special ("03OG_rechts_accessible_wc", "01OG_rechts_beh_wc.json"),
    # special ("03OG_rechts_herren_wc", "01OG_rechts_herren_wc.json"),
    # ("03OG_links_klein_damen", "03OG_links_klein_damen.json"),
    # ("03OG_links_klein_herren", "03OG_links_klein_herren.json"),
    # ("03OG_oben_links_barr", "03OG_oben_links_barr.json"),
    # ("03OG_oben_rechts_barr", "03OG_oben_rechts_barr.json"),
    ("04OG_damen", "04OG_damen.json"),
    ("04OG_herren", "04OG_herren.json"),
]

print(f"Total rooms to generate: {len(ROOM_LIST)}")
for room_name, room_file in tqdm(ROOM_LIST):
    print(f"Generating room: {room_name} from file: {room_file}")
    try:
        with open(Path(__file__).parent.parent.parent / "out_json" / room_file, "r") as f:
            room_data = json.load(f)

        assembly = generate_map(room_data)
        output_path = OUTPUT_DIR / f"{room_name}.stl"
        assembly.save(str(output_path), exportType="STL")
        print(f"Saved generated map to: {output_path}")
    except Exception as e:
        print(f"Error generating room {room_name}: {e}")