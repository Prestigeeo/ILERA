"""Local-demo configuration; real patient operation is intentionally unsupported."""

from pathlib import Path
from typing import Literal

from pydantic import Field, SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_prefix="ILERA_CORE_", env_file=".env", extra="ignore")

    synthetic_only: Literal[True] = True
    database_path: Path = Path("var/ilera-demo.sqlite3")
    allowed_origins: list[str] = ["http://localhost:3000"]
    cookie_secure: bool = False
    expose_staff_otp: bool = False
    session_seconds: int = Field(default=3600, ge=60, le=7200)
    login_limit: int = Field(default=10, ge=1, le=100)
    login_window_seconds: int = Field(default=300, ge=60, le=3600)
    intelligence_base_url: str = "http://127.0.0.1:8001"
    intelligence_timeout_seconds: float = Field(default=1.5, gt=0, le=60)
    intelligence_jwt_secret: SecretStr | None = None
    intelligence_jwt_issuer: str = "ilera-core-backend"
    intelligence_jwt_audience: str = "ilera-intelligence"
    reference_data_dir: Path = Path(__file__).resolve().parents[3] / "data" / "reference"
