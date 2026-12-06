import pytest
from fastapi import Depends, FastAPI
from fastapi.testclient import TestClient

from app.auth import require_token
from app.main import app

PROTECTED = ["/probe"]
# Real routes on the real app.
REAL_PROTECTED = [("POST", "/cutout"), ("POST", "/suggest"), ("POST", "/translate")]


def _client() -> TestClient:
    probe = FastAPI()

    @probe.get("/probe", dependencies=[Depends(require_token)])
    def _probe() -> dict[str, bool]:
        return {"ok": True}

    return TestClient(probe)


def test_health_is_open() -> None:
    assert TestClient(app).get("/health").status_code == 200


@pytest.mark.parametrize("path", PROTECTED)
@pytest.mark.parametrize(
    "headers",
    [{}, {"Authorization": "Bearer wrong"}, {"Authorization": "test-token"}],
)
def test_endpoints_need_the_token(path: str, headers: dict[str, str]) -> None:
    assert _client().get(path, headers=headers).status_code == 401


@pytest.mark.parametrize(("method", "path"), REAL_PROTECTED)
@pytest.mark.parametrize(
    "headers",
    [{}, {"Authorization": "Bearer wrong"}, {"Authorization": "test-token"}],
)
def test_real_endpoints_need_the_token(method: str, path: str, headers: dict[str, str]) -> None:
    assert TestClient(app).request(method, path, headers=headers).status_code == 401


def test_right_token_passes() -> None:
    r = _client().get("/probe", headers={"Authorization": "Bearer test-token"})
    assert r.status_code == 200
