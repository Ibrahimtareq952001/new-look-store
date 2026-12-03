"""AI service: background removal and product suggestions arrive in P6."""
from fastapi import FastAPI

app = FastAPI(title="New Look AI")


@app.get("/health")
def health() -> dict[str, bool]:
    return {"ok": True}
