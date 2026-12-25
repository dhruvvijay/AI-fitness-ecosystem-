import base64
import hashlib
import json
import secrets
import time
from urllib.parse import urlencode

import httpx
from cryptography.fernet import Fernet
from fastapi import APIRouter, Depends, Request
from fastapi.responses import RedirectResponse

from auth import check, current, env, key, origin
from core import owned
from db import Integration, database

router = APIRouter()
cipher = Fernet(
    base64.urlsafe_b64encode(hashlib.sha256(("music" + key).encode()).digest())
)
redirect = origin + "/api/v1/integrations/spotify/callback"


def account(db, u):
    return owned(db, u, Integration).filter_by(provider="spotify").first()


@router.get("/integrations/spotify/start")
def start(request: Request, u=Depends(current)):
    check(
        env("SPOTIFY_CLIENT_ID") and env("SPOTIFY_CLIENT_SECRET"),
        "Spotify needs configuration",
        503,
    )
    state = secrets.token_urlsafe(32)
    request.session["spotify"] = [state, u.id]
    return RedirectResponse(
        "https://accounts.spotify.com/authorize?"
        + urlencode(
            dict(
                client_id=env("SPOTIFY_CLIENT_ID"),
                response_type="code",
                redirect_uri=redirect,
                state=state,
                scope="user-read-playback-state user-modify-playback-state playlist-read-private",
            )
        )
    )


def exchange(db, obj, data):
    r = httpx.post(
        "https://accounts.spotify.com/api/token",
        auth=(env("SPOTIFY_CLIENT_ID"), env("SPOTIFY_CLIENT_SECRET")),
        data=data,
        timeout=12,
    )
    check(r.is_success, "Reconnect Spotify", 409)
    x = r.json()
    x["expires"] = time.time() + x["expires_in"] - 60
    x.setdefault("refresh_token", data.get("refresh_token"))
    obj.cipher = cipher.encrypt(json.dumps(x).encode()).decode()
    db.add(obj)
    db.commit()
    return x


@router.get("/integrations/spotify/callback")
def callback(
    request: Request, state: str, code: str, u=Depends(current), db=Depends(database)
):
    check(
        request.session.pop("spotify", None) == [state, u.id],
        "Invalid OAuth state",
        403,
    )
    exchange(
        db,
        account(db, u) or Integration(user_id=u.id, provider="spotify"),
        dict(grant_type="authorization_code", code=code, redirect_uri=redirect),
    )
    return RedirectResponse(origin + "/music")


@router.delete("/integrations/spotify")
def disconnect(u=Depends(current), db=Depends(database)):
    owned(db, u, Integration).filter_by(provider="spotify").delete()
    db.commit()


def spotify(db, u, method, path, body=None):
    obj = account(db, u)
    check(obj, "Connect Spotify first.", 409)
    x = json.loads(cipher.decrypt(obj.cipher))
    if x["expires"] <= time.time():
        x = exchange(
            db, obj, dict(grant_type="refresh_token", refresh_token=x["refresh_token"])
        )
    r = httpx.request(
        method,
        "https://api.spotify.com/v1/me/" + path,
        headers={"Authorization": "Bearer " + x["access_token"]},
        json=body,
        timeout=10,
    )
    check(
        r.is_success,
        "Check your Spotify permissions, Premium entitlement and active device.",
        409,
    )
    return r.json() if r.content else {}


@router.get("/music")
def player(u=Depends(current), db=Depends(database)):
    if not account(db, u):
        return dict(connected=False)
    return dict(connected=True, player=spotify(db, u, "GET", "player"))


@router.get("/music/playlists")
def playlists(u=Depends(current), db=Depends(database)):
    return spotify(db, u, "GET", "playlists")


@router.post("/music/{action}")
def control(
    action: str,
    playlist: str = "",
    value: int = 0,
    u=Depends(current),
    db=Depends(database),
):
    check(
        action in ["play", "pause", "next", "previous", "shuffle", "volume", "repeat"]
        and 0 <= value <= 100,
        "Invalid action",
        422,
    )
    path = action + {
        "volume": f"?volume_percent={value}",
        "shuffle": "?state=" + ("true" if value else "false"),
        "repeat": "?state=" + ("context" if value else "off"),
    }.get(action, "")
    return spotify(
        db,
        u,
        "POST" if action in ["next", "previous"] else "PUT",
        "player/" + path,
        dict(context_uri="spotify:playlist:" + playlist) if playlist else None,
    )


@router.get("/reports")
def reports(u=Depends(current)):
    url = env("POWERBI_REPORT_URL", "")
    return dict(url=url if url.startswith("https://app.powerbi.com/groups/") else "")


@router.get("/videos/{i}")
def videos(i: int, db=Depends(database), u=Depends(current)):
    from auth import cache, limit
    from training import exercise

    m = exercise(i, db, u)
    check(env("YOUTUBE_API_KEY"), "YouTube API needs configuration", 503)
    k = "videos:" + str(i)
    if cache.get(k):
        return json.loads(cache.get(k))
    limit("videos" + str(u.id))
    r = httpx.get(
        "https://www.googleapis.com/youtube/v3/search",
        params=dict(
            key=env("YOUTUBE_API_KEY"),
            part="snippet",
            type="video",
            videoEmbeddable="true",
            safeSearch="strict",
            q=m.name + " exercise proper form",
            maxResults=3,
        ),
    )
    check(r.is_success, "Video search unavailable", 502)
    items = [
        dict(id=a["id"]["videoId"], title=a["snippet"]["title"])
        for a in r.json()["items"]
    ]
    cache.setex(k, 3600, json.dumps(items))
    return items
