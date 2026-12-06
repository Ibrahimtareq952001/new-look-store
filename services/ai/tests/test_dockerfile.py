"""The AI image must not run as root. Pinned on the Dockerfile text; no image is built."""

from pathlib import Path

LINES = [
    line.strip()
    for line in (Path(__file__).resolve().parents[1] / "Dockerfile").read_text().splitlines()
]


def _index(prefix: str, last: bool = False) -> int:
    hits = [i for i, line in enumerate(LINES) if line.startswith(prefix)]
    assert hits, f"no {prefix} line"
    return hits[-1] if last else hits[0]


def test_runs_as_app_not_root() -> None:
    user = _index("USER ", last=True)
    assert LINES[user] == "USER app"
    assert user < _index("CMD ")


def test_models_dir_is_owned_by_app_before_user() -> None:
    chown = [i for i, line in enumerate(LINES) if line.startswith("RUN ") and "chown app /models" in line]
    assert chown, "no chown app /models line"
    assert chown[0] < _index("USER app")
