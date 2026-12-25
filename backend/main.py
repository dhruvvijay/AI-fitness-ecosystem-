import json
import logging

from fastapi import Depends, FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from sqlalchemy import text
from starlette.middleware.sessions import SessionMiddleware

import auth
import core
import integrations
import nutrition
import training
import journal
from db import engine, env

from fastapi.middleware.cors import CORSMiddleware

MOBILE_ORIGINS = ("capacitor://localhost", "https://localhost")

app = FastAPI(title="PulseFit", version="1.0")
app.add_middleware(
    SessionMiddleware, secret_key=auth.key, https_only=auth.secure, same_site="lax"
)
for module in [auth, core, nutrition, training, integrations, journal]:
    app.include_router(module.router, prefix="/api/v1")


@app.exception_handler(RequestValidationError)
async def invalid(request, exc):
    error = exc.errors()[0]
    return JSONResponse({"detail": str(error["loc"][-1]) + ": " + error["msg"]}, 422)


@app.middleware("http")
async def protect(request: Request, call_next):
    path = request.url.path
    native = request.headers.get("x-pulse-client") == "native"
    if native and (
        request.cookies or request.headers.get("origin") not in (*MOBILE_ORIGINS, None)
    ):
        return JSONResponse({"detail": "Use an approved client without cookies"}, 403)
    if request.method not in ["GET", "HEAD", "OPTIONS"]:
        if request.headers.get("x-pulse") != "1" or (
            not native and request.headers.get("sec-fetch-site") == "cross-site"
        ):
            return JSONResponse({"detail": "Request blocked"}, 403)
        if int(request.headers.get("content-length", "0")) > 6500000:
            return JSONResponse({"detail": "Request too large"}, 413)
        if "/auth/" in path:
            try:
                auth.limit(request.client.host + path, 50)
            except HTTPException as e:
                return JSONResponse({"detail": e.detail}, 429)
    r = await call_next(request)
    member = getattr(request.state, "member", None)
    if (
        member
        and request.method in ("POST", "PATCH", "DELETE")
        and r.status_code < 300
        and (
            not path.endswith("/journal/import")
            or request.query_params.get("preview") == "false"
        )
    ):
        from starlette.concurrency import run_in_threadpool

        try:
            await run_in_threadpool(auth.cache.incr, "changes:" + str(member))
        except auth.redis.RedisError:
            logging.warning("Refresh signal unavailable")

    if auth.secure:
        r.headers["Strict-Transport-Security"] = "max-age=31536000"
    r.headers.update(
        {
            "Cache-Control": "no-store",
            "X-Content-Type-Options": "nosniff",
            "Referrer-Policy": "no-referrer",
            "X-Frame-Options": "DENY",
        }
    )
    logging.getLogger("uvicorn.error").info(
        json.dumps(dict(path=path, status=r.status_code))
    )
    return r


app.add_middleware(
    CORSMiddleware,
    allow_origins=list(MOBILE_ORIGINS),
    allow_credentials=False,
    allow_methods=["GET", "POST", "PATCH", "DELETE"],
    allow_headers=["X-Pulse", "X-Pulse-Client", "Authorization", "Content-Type"],
)


@app.get("/api/v1/health")
def health():
    with engine.connect() as c:
        c.execute(text("SELECT 1"))
    return dict(database=True, redis=auth.cache.ping())


@app.get("/api/v1/changes")
def changes(u=Depends(auth.current)):
    return {
        "revision": int(auth.cache.get("changes:" + str(u.id)) or 0),
        "member": u.id,
    }


@app.get("/api/v1/config")
def config():
    return dict(
        scheduled=env("PULSE_RENDER_FREE") != "1",
        previewLogin=auth.preview_password_login(),
        guest=auth.development and env("ENABLE_GUEST") == "1",
        youtube=bool(env("YOUTUBE_API_KEY")),
        google=bool(env("GOOGLE_CLIENT_ID")),
        local=auth.development and not auth.mail_configured(),
    )


import asyncio

from fastapi import WebSocket, WebSocketDisconnect

from db import Record, Session, Token, now


@app.websocket("/api/v1/events")
async def events(ws: WebSocket):
    if ws.headers.get("origin") != auth.origin:
        await ws.close()
        return
    try:
        with Session() as db:
            uid = auth.current(ws, db).id
    except HTTPException:
        await ws.close()
        return
    await ws.accept()
    last = None
    try:
        while True:
            with Session() as db:
                t = db.get(Token, ws.state.sid)
                if not t or t.expires <= now():
                    break
                n = (
                    db.query(Record)
                    .filter_by(user_id=uid, kind="notifications")
                    .order_by(Record.id.desc())
                    .first()
                )
                if n and last is not None and n.id > last:
                    await ws.send_json(n.data)
                last = n.id if n else 0
            try:
                await asyncio.wait_for(ws.receive_text(), timeout=10)
            except asyncio.TimeoutError:
                pass
    except WebSocketDisconnect:
        return
    await ws.close()
