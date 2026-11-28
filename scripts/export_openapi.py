"""Export OpenAPI JSON specification to docs/api/openapi.json."""

from __future__ import annotations

import json
from pathlib import Path

from ilera_intelligence.core.config import get_settings
from ilera_intelligence.main import create_app


def main() -> None:
    root = Path(__file__).resolve().parents[1]
    out_path = root / "docs" / "api" / "openapi.json"
    out_path.parent.mkdir(parents=True, exist_ok=True)
    app = create_app(get_settings())
    out_path.write_text(json.dumps(app.openapi(), indent=2), encoding="utf-8")
    print(f"Exported OpenAPI spec to {out_path}")


if __name__ == "__main__":
    main()
