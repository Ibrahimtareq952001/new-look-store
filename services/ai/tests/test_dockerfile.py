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


def test_user_app_comes_after_every_run() -> None:
    runs = [i for i, line in enumerate(LINES) if line.startswith("RUN ")]
    assert runs
    assert _index("USER app") > max(runs)


def test_numba_cache_dir_is_writable_by_app() -> None:
    # rembg -> pymatting uses numba @njit(cache=True); without a writable cache dir the first /cutout is a 500.
    env = [line for line in LINES if line.startswith("ENV ") and "NUMBA_CACHE_DIR=" in line]
    assert env, "no ENV NUMBA_CACHE_DIR line"
    assert "NUMBA_CACHE_DIR=/tmp/numba" in env[0]
