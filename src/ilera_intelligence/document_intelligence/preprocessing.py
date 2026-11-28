"""Image orientation normalization and quality checks via Pillow."""

from __future__ import annotations

import io
from dataclasses import dataclass

from PIL import Image, ImageOps


@dataclass(frozen=True)
class PreprocessedImageResult:
    """Result of image EXIF orientation normalization and quality inspection."""

    image_bytes: bytes
    width: int
    height: int
    low_resolution_warning: bool


def preprocess_image(raw_bytes: bytes) -> PreprocessedImageResult:
    """Normalize EXIF orientation, convert to grayscale PNG, and flag low-resolution scans."""
    with Image.open(io.BytesIO(raw_bytes)) as img:
        transposed = ImageOps.exif_transpose(img)
        gray = ImageOps.grayscale(transposed)
        width, height = gray.size
        out = io.BytesIO()
        gray.save(out, format="PNG")
        low_res = width < 600 or height < 400
        return PreprocessedImageResult(
            image_bytes=out.getvalue(),
            width=width,
            height=height,
            low_resolution_warning=low_res,
        )
