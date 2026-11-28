"""Lightweight operational metrics registry (Prometheus text format)."""

from __future__ import annotations

from collections import defaultdict
from threading import Lock


class MetricsRegistry:
    """Thread-safe in-memory operational counter and latency summary registry."""

    def __init__(self) -> None:
        self._lock = Lock()
        self._counters: dict[tuple[str, tuple[tuple[str, str], ...]], int] = defaultdict(int)
        self._latency_sum_ms: dict[str, float] = defaultdict(float)
        self._latency_count: dict[str, int] = defaultdict(int)

    def inc(self, name: str, value: int = 1, **labels: str) -> None:
        """Increment counter metric."""
        key = (name, tuple(sorted(labels.items())))
        with self._lock:
            self._counters[key] += value

    def observe_latency(self, endpoint: str, duration_ms: float) -> None:
        """Record endpoint latency observation in milliseconds."""
        with self._lock:
            self._latency_sum_ms[endpoint] += duration_ms
            self._latency_count[endpoint] += 1

    def render_prometheus(self) -> str:
        """Render metrics in Prometheus exposition text format."""
        lines: list[str] = []
        with self._lock:
            for (name, labels), val in sorted(self._counters.items()):
                if labels:
                    label_str = ",".join(f'{k}="{v}"' for k, v in labels)
                    lines.append(f"{name}{{{label_str}}} {val}")
                else:
                    lines.append(f"{name} {val}")
            for endpoint, total_ms in sorted(self._latency_sum_ms.items()):
                count = self._latency_count[endpoint]
                lines.append(f'ilera_request_duration_ms_sum{{endpoint="{endpoint}"}} {total_ms:.3f}')
                lines.append(f'ilera_request_duration_ms_count{{endpoint="{endpoint}"}} {count}')
        return "\n".join(lines) + ("\n" if lines else "")

    def reset(self) -> None:
        """Reset metrics (used in tests)."""
        with self._lock:
            self._counters.clear()
            self._latency_sum_ms.clear()
            self._latency_count.clear()


metrics = MetricsRegistry()
