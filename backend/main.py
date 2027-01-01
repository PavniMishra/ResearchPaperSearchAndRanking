"""Validated APIs and same-origin static assets. Run: uvicorn backend.main:app."""
import logging
import os
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Annotated
from uuid import UUID

import psycopg
from fastapi import FastAPI, Header, HTTPException, Query, Request, Response
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from .models import Paper, PaperId
from .store import PostgresStore

ROOT = Path(__file__).resolve().parents[1]
LOG = logging.getLogger(__name__)
Workspace = Annotated[UUID, Header(alias="X-Workspace-ID", description="Private, random browser workspace identifier")]

def create_app(store=None):
    if store is None and os.getenv("DATABASE_URL"):
        store = PostgresStore(os.environ["DATABASE_URL"])

    @asynccontextmanager
    async def lifespan(app):
        if store is not None:
            store.initialize()
        yield

    app = FastAPI(title="ResearchLens API", version="1.0.0", lifespan=lifespan,
                  description="Offline search data and PostgreSQL-backed reading lists.")

    @app.exception_handler(psycopg.Error)
    async def database_failure(request: Request, exc: psycopg.Error):
        LOG.error("Database operation failed: %s", type(exc).__name__)
        return JSONResponse(status_code=503, content={"detail": "Reading list database unavailable."})

    def require_store():
        if store is None:
            raise HTTPException(503, "Configure DATABASE_URL to enable reading lists.")
        return store

    @app.get("/api/health")
    def health():
        require_store().ping()
        return {"status": "ok", "database": "reachable"}

    @app.get("/api/catalog/{asset}")
    def catalog(asset: str):
        if asset not in {"papers.json", "index.json"}:
            raise HTTPException(404, "Unknown catalog asset")
        return FileResponse(ROOT / "dist" / "data" / asset, media_type="application/json")

    @app.get("/api/reading-list", response_model=list[Paper])
    def reading_list(workspace: Workspace, response: Response):
        response.headers["Cache-Control"] = "no-store"
        return require_store().list(workspace)

    @app.put("/api/reading-list", response_model=Paper)
    def save_paper(paper: Paper, workspace: Workspace):
        return require_store().save(workspace, paper)

    @app.delete("/api/reading-list", status_code=204)
    def delete_paper(workspace: Workspace, paper_id: Annotated[PaperId, Query()]):
        require_store().delete(workspace, paper_id)
        return Response(status_code=204)

    app.mount("/legacy", StaticFiles(directory=ROOT / "dist", html=True), name="legacy")
    built = ROOT / "frontend" / "dist"
    if built.is_dir():
        app.mount("/", StaticFiles(directory=built, html=True), name="frontend")
    return app

app = create_app()
