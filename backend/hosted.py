"""Same-origin SPA, API and WebSocket routes behind managed HTTPS."""
from pathlib import Path
from starlette.exceptions import HTTPException
from starlette.staticfiles import StaticFiles
from main import app


class WebUI(StaticFiles):
    async def get_response(self, path, scope):
        if path == "api" or path.startswith("api/"):
            raise HTTPException(404)
        try:
            return await super().get_response(path, scope)
        except HTTPException as exc:
            if exc.status_code != 404 or "." in path or path.startswith("assets/"):
                raise
            return await super().get_response("index.html", scope)


app.mount("/", WebUI(directory=Path(__file__).resolve().parents[1] / "frontend" / "dist", html=True))
