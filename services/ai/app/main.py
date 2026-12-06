"""AI service: background removal and product suggestions arrive in P6."""
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI

from app.config import get_settings
from app.cutout import router as cutout_router


@asynccontextmanager
async def lifespan(_: FastAPI) -> AsyncIterator[None]:
    get_settings()  # refuses to start without AI_TOKEN
    yield


app = FastAPI(title="New Look AI", lifespan=lifespan)


@app.get("/health")
def health() -> dict[str, bool]:
    return {"ok": True}


app.include_router(cutout_router)
