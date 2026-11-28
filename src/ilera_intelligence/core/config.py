"""Application configuration loaded via environment variables."""

from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import Field, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

PACKAGE_ROOT = Path(__file__).resolve().parents[3]


class Settings(BaseSettings):
    """Runtime settings for the ILERA Intelligence Service."""

    model_config = SettingsConfigDict(
        env_prefix="ILERA_",
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    env: Literal["development", "test", "staging", "production"] = "development"
    service_name: str = "ilera-intelligence"
    service_version: str = "0.1.0"
    synthetic_only: bool = True
    log_level: str = "INFO"

    # Integration
    backend_base_url: str = "http://localhost:8000"
    backend_timeout_seconds: float = Field(default=5.0, gt=0.1, le=60.0)

    # Service-to-service JWT configuration
    jwt_secret: str = "dev-only-synthetic-secret-change-in-staging-32bytes"  # noqa: S105
    jwt_algorithm: str = "HS256"
    jwt_issuer: str = "ilera-core-backend"
    jwt_audience: str = "ilera-intelligence"

    @model_validator(mode="after")
    def _reject_default_secret_in_prod(self) -> "Settings":
        if self.env in {"staging", "production"} and self.jwt_secret.startswith("dev-only-"):
            raise ValueError("ILERA_JWT_SECRET must be set to a strong secret in staging/production.")
        return self

    # Resource & Security Limits
    max_upload_bytes: int = Field(default=10 * 1024 * 1024, gt=1024)
    max_pdf_pages: int = Field(default=20, gt=0, le=100)
    max_image_pixels: int = Field(default=25_000_000, gt=1000)
    max_request_bytes: int = Field(default=5 * 1024 * 1024, gt=1024)
    rate_limit_per_minute: int = Field(default=120, gt=0)

    # Model & OCR options
    model_provider: Literal["none", "mock"] = "none"
    model_id: str = "none"
    ocr_engine: Literal["auto", "tesseract", "fallback"] = "auto"

    # Reference artifact locations
    data_dir: Path = PACKAGE_ROOT / "data"
    reference_dir: Path = PACKAGE_ROOT / "data" / "reference"
    policy_version: str = "ilera-policy-v1.0"
    terminology_version: str = "ilera-loinc-subset-v1.0"
    coefficient_version: str = "ilera-impact-coeff-v1.0"


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    """Return cached runtime settings instance."""
    return Settings()
