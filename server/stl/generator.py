import uuid
from typing import List, Tuple, Union, NamedTuple, Literal

from pydantic import BaseModel

from .. import Generator
from .tactile_sign import Sign, SignContent
from pathlib import Path

class Generator(Generator):
    class JobParameters(BaseModel):
        text:str
        braille: str
        fast: bool
        has_qr_code: bool
    class GeneratorParameters(BaseModel):
        min_width: Union[float, int] = 10
        max_width: Union[float, int] = 210
        min_height: Union[float, int] = 30
        max_height: Union[float, int] = 210
        thickness: Union[float, int] = 1
        corner_radius: Union[float, int] = 5
        border_thickness: Union[float, int] = 1
        border_distance: Union[float, int] = 2
        font_size: Union[float, int] = 24
        font_thickness: Union[float, int] = 1.2
        font: str = "AVHersheySimplexLight.ttf"
        font_style: Literal["regular", "bold", "italic"] = "regular"
        font_chamfer: Union[float, int] = 1.2
        padding: Union[float, int] = 5
        content_box_padding: Union[float, int] = 10
        qr_code_width: Union[float, int] = 50
        qr_code_height: Union[float, int] = 50
        qr_code_edge_len: Union[float, int] = 20
        text_start_mark_size: Union[float, int] = 8
        braille_start_mark_size: Union[float, int] = 8
        start_mark: bool = False
        image_width: int = 600
        image_height: int = 600
        image_color_theme: str = "default"
        image_view: str = "top"
        image_zoom: Union[int, float] = 1.0

    def run(self, work_dir:Path)->List[Tuple[Path, str]]:
        sign = Sign(content=SignContent(self.JobParameters.text, self.JobParameters.braille),
                    min_width=self.GeneratorParameters.min_width,
                    max_width=self.GeneratorParameters.max_width,
                    min_height=self.GeneratorParameters.min_height,
                    max_height=self.GeneratorParameters.max_height,
                    thickness=self.GeneratorParameters.thickness,
                    corner_radius=self.GeneratorParameters.corner_radius,
                    border_thickness=self.GeneratorParameters.border_thickness,
                    border_distance=self.GeneratorParameters.border_distance,
                    font_size=self.GeneratorParameters.font_size,
                    font_thickness=self.GeneratorParameters.font_thickness,
                    font=(Path(__file__)/Path(self.GeneratorParameters.font)).as_posix(),
                    font_style=self.GeneratorParameters.font_style,
                    font_chamfer=self.GeneratorParameters.font_chamfer,
                    padding=self.GeneratorParameters.padding,
                    content_box_padding=self.GeneratorParameters.content_box_padding,
                    has_qr_code=self.JobParameters.has_qr_code,
                    qr_code_width=self.GeneratorParameters.qr_code_width,
                    qr_code_height=self.GeneratorParameters.qr_code_height,
                    qr_code_edge_len=self.GeneratorParameters.qr_code_edge_len,
                    text_start_mark_size=self.GeneratorParameters.text_start_mark_size,
                    braille_start_mark_size=self.GeneratorParameters.braille_start_mark_size,
                    start_mark=self.GeneratorParameters.start_mark,
                    fast=self.JobParameters.fast).render()

        export_glb = work_dir / (str(uuid.uuid4()) + ".glb")
        sign.export(export_glb.as_posix(), angularTolerance=0.5)

        export_stl = work_dir / (str(uuid.uuid4()) + ".stl")
        sign.export(export_stl.as_posix(), angularTolerance=0.5)

        png_render_options = {"width": self.GeneratorParameters.image_width,
                              "height": self.GeneratorParameters.image_height,
                              "color_theme": self.GeneratorParameters.image_color_theme,
                              "view": self.GeneratorParameters.image_view,
                              "zoom": self.GeneratorParameters.image_zoom,
                              "edge_width": 0
        }

        export_png = work_dir / (str(uuid.uuid4()) + ".png")
        sign.exportPNG(file_path=export_png.as_posix(), options=png_render_options)

        return [(export_png, "image"), (export_glb, "preview"), (export_stl, "download")]
