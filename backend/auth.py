import hashlib
import secrets
import smtplib
from datetime import timedelta, timezone
from email.message import EmailMessage

import jwt
import redis
from argon2 import PasswordHasher
from argon2.exceptions import VerifyMismatchError
from authlib.integrations.starlette_client import OAuth
from fastapi import (
    APIRouter,
    BackgroundTasks,
    Depends,
    HTTPException,
    Request,
    Response,
)
from fastapi.responses import RedirectResponse
from pydantic import BaseModel, EmailStr, Field, SecretStr

from db import Profile, Token, User, database, env, now

router = APIRouter()
key = env("SECRET_KEY", "")
if len(key) < 32:
    raise RuntimeError("Set SECRET_KEY with at least 32 random bytes")
origin = env("APP_URL", "http://localhost:5173")
secure = origin.startswith("https:")
development = not secure or env("PRIVATE_DEVELOPMENT") == "1"
cache = redis.Redis.from_url(env("REDIS_URL", "redis://127.0.0.1/0"))
ph = PasswordHasher()
oauth = OAuth()
oauth.register(
    "google",
    client_id=env("GOOGLE_CLIENT_ID"),
    client_secret=env("GOOGLE_CLIENT_SECRET"),
    server_metadata_url="https://accounts.google.com/.well-known/openid-configuration",
    client_kwargs={"scope": "openid email profile"},
)


def digest(value):
    return hashlib.sha256(value.encode()).hexdigest()


def check(ok, msg="Please sign in again", code=401):
    if not ok:
        raise HTTPException(code, msg)


def limit(name, count=12):
    k = "rate:" + digest(name)
    n = cache.incr(k)
    if n == 1:
        cache.expire(k, 300)
    check(n <= count, "Too many attempts. Try again in five minutes.", 429)


def mail(address, kind, raw):
    link = f"{origin}/{kind}#" + raw
    m = EmailMessage()
    m["From"] = env("MAIL_FROM") or "pulse@localhost"
    m["To"] = address
    m["Subject"] = "PulseFit • " + kind.replace("-", " ")
    m.set_content("Open this link within 30 minutes to continue.\n" + link)
    deliver(m)


def mail_configured():
    return bool(env("SMTP_HOST") or env("RESEND_API_KEY"))


def deliver(m):
    if env("RESEND_API_KEY"):
        import httpx

        # Never log an email body, token, authorization header or provider response.
        try:
            response = httpx.post(
                "https://api.resend.com/emails",
                headers={"Authorization": "Bearer " + env("RESEND_API_KEY")},
                json={"from": str(m["From"]), "to": [str(m["To"])],
                      "subject": str(m["Subject"]), "text": m.get_content()},
                timeout=15, follow_redirects=False,
            )
        except httpx.HTTPError:
            raise OSError("Mail provider unavailable") from None
        if not response.is_success:
            raise OSError("Mail provider rejected delivery")
        return
    if not env("SMTP_HOST"):
        if not development:
            raise RuntimeError("Configure SMTP")
        from pathlib import Path

        Path("outbox").mkdir(mode=0o700, exist_ok=True)
        Path("outbox", secrets.token_hex(12) + ".eml").write_bytes(m.as_bytes())
        return
    import ssl

    port = int(env("SMTP_PORT", "587"))
    context = ssl.create_default_context()
    transport = (
        smtplib.SMTP_SSL(env("SMTP_HOST"), port, timeout=15, context=context)
        if port == 465
        else smtplib.SMTP(env("SMTP_HOST"), port, timeout=15)
    )
    with transport as s:
        if port != 465:
            s.starttls(context=context)
        if env("SMTP_USER"):
            s.login(env("SMTP_USER"), env("SMTP_PASSWORD"))
        s.send_message(m)


def ticket(db, user, kind, bg):
    db.query(Token).filter_by(user_id=user.id, kind=kind).delete()
    raw = secrets.token_urlsafe(40)
    db.add(
        Token(
            user_id=user.id,
            kind=kind,
            digest=digest(raw),
            expires=now() + timedelta(minutes=30),
        )
    )
    db.commit()
    bg.add_task(mail, user.email, kind, raw)


def issue(db, u, request, response, remember=False, t=None):
    raw = secrets.token_urlsafe(40)
    if t is None:
        t = Token(
            user_id=u.id,
            kind="login",
            expires=now() + timedelta(days=30 if remember else 1),
            agent=request.headers.get("user-agent", "")[:190],
        )
        db.add(t)
    t.digest = digest(raw)
    db.commit()
    access = jwt.encode(
        dict(
            sub=str(u.id),
            sid=t.id,
            exp=(now() + timedelta(minutes=15)).replace(tzinfo=timezone.utc),
        ),
        key,
        algorithm="HS256",
    )
    if request.headers.get("x-pulse-client") == "native" and request.url.path.endswith(
        ("/auth/login", "/auth/refresh")
    ):
        # Never exchange a web cookie for script-readable tokens.
        response.headers["Cache-Control"] = "no-store"
        return {"access": access, "refresh": raw}
    for name, value, life in [
        ("access", access, 900),
        ("refresh", raw, int((t.expires - now()).total_seconds())),
    ]:
        response.set_cookie(
            name,
            value,
            max_age=life if remember else None,
            httponly=True,
            secure=secure,
            samesite="lax",
        )
    return {"ok": True}


def preview_password_login():
    return (
        env("PRIVATE_DEVELOPMENT") == "1"
        and env("PREVIEW_PASSWORD_LOGIN") == "1"
        and not mail_configured()
    )


def allowed_email(email):
    return env("PULSE_RENDER_FREE") != "1" or email.lower() == env("PULSE_OWNER_EMAIL", "").lower()


def may_sign_in(user):
    return (
        user
        and user.active
        and allowed_email(user.email)
        and (
            user.verified
            or (
                preview_password_login() and user.role == "USER" and bool(user.password)
            )
        )
    )


def credential(request, name):
    if request.headers.get("x-pulse-client") == "native":
        return request.headers.get("authorization", "").removeprefix("Bearer ")
    return request.cookies.get(name, "")


def current(request: Request, db=Depends(database)):
    try:
        claims = jwt.decode(credential(request, "access"), key, algorithms=["HS256"])
    except jwt.InvalidTokenError:
        raise HTTPException(401, "Please sign in")
    t = db.get(Token, claims["sid"])
    check(
        t
        and t.kind == "login"
        and str(t.user_id) == claims["sub"]
        and t.expires > now()
    )
    request.state.sid = t.id
    request.state.member = t.user_id
    u = db.get(User, t.user_id)
    check(may_sign_in(u))
    if request.headers.get("x-pulse-client") == "native":
        check(u.verified)
    return u


class Email(BaseModel):
    email: EmailStr


class Login(Email):
    password: SecretStr
    remember: bool = False


class Register(Login):
    first: str = Field(min_length=1, max_length=60, pattern=r"\S")
    last: str = Field(min_length=1, max_length=60, pattern=r"\S")
    phone: str = Field("", max_length=32)
    terms: bool
    confirm: SecretStr


def hashed(p, c):
    v = p.get_secret_value()
    check(
        p == c and 12 <= len(v) <= 128 and not v.isalpha() and len(set(v)) >= 6,
        "Use matching passwords with 12–128 characters and a mix of letters, numbers or symbols.",
        422,
    )
    return ph.hash(v)


@router.post("/auth/register")
def register(x: Register, bg: BackgroundTasks, db=Depends(database)):
    check(x.terms, "Accept terms to continue", 422)
    check(allowed_email(x.email), "Registration is restricted to the test owner.", 403)
    pw = hashed(x.password, x.confirm)
    email = x.email.lower()
    u = db.query(User).filter_by(email=email).first()
    if not u:
        u = User(
            email=email,
            password=pw,
            first=x.first.strip(),
            last=x.last.strip(),
            phone=x.phone,
        )
        db.add(u)
        db.flush()
        db.add(Profile(user_id=u.id))
        ticket(db, u, "verify-email", bg)
    return {"message": "If eligible, check your inbox for a verification link."}


@router.post("/auth/login")
def login(x: Login, request: Request, response: Response, db=Depends(database)):
    limit("login" + x.email.lower())
    u = db.query(User).filter_by(email=x.email.lower()).first()
    try:
        valid = (
            u
            and u.active
            and u.password
            and ph.verify(u.password, x.password.get_secret_value())
        )
    except VerifyMismatchError:
        valid = False
    check(valid, "Incorrect email or password.")
    if request.headers.get("x-pulse-client") == "native":
        check(u.verified, "Verify your email before signing in on this device.", 403)
    check(may_sign_in(u), "Check your email to verify your account.", 403)
    return issue(db, u, request, response, x.remember)


@router.post("/auth/refresh")
def refresh(request: Request, response: Response, db=Depends(database)):
    t = (
        db.query(Token)
        .filter_by(kind="login", digest=digest(credential(request, "refresh")))
        .with_for_update()
        .first()
    )
    check(t and t.expires > now())
    u = db.get(User, t.user_id)
    check(may_sign_in(u))
    if request.headers.get("x-pulse-client") == "native":
        check(u.verified)
    return issue(db, u, request, response, (t.expires - t.created).days > 2, t)


@router.post("/auth/logout")
@router.post("/auth/logout-all")
def logout(
    request: Request, response: Response, u=Depends(current), db=Depends(database)
):
    q = db.query(Token).filter_by(user_id=u.id, kind="login")
    if request.url.path.endswith("logout"):
        q = q.filter_by(id=request.state.sid)
    q.delete()
    db.commit()
    for k in ["access", "refresh"]:
        response.delete_cookie(k)
    return {"ok": True}


@router.get("/auth/sessions")
def sessions(request: Request, u=Depends(current), db=Depends(database)):
    return [
        dict(
            id=t.id, agent=t.agent, current=t.id == request.state.sid, expires=t.expires
        )
        for t in db.query(Token)
        .filter_by(user_id=u.id, kind="login")
        .filter(Token.expires > now())
    ]


@router.delete("/auth/sessions/{sid}")
def revoke(sid: int, u=Depends(current), db=Depends(database)):
    db.query(Token).filter_by(user_id=u.id, id=sid, kind="login").delete()
    db.commit()


@router.post("/auth/resend")
@router.post("/auth/forgot-password")
def forgot(x: Email, request: Request, bg: BackgroundTasks, db=Depends(database)):
    u = db.query(User).filter_by(email=x.email.lower()).first()
    if u and u.active and u.verified == request.url.path.endswith("forgot-password"):
        ticket(db, u, "reset-password" if u.verified else "verify-email", bg)
    return {"message": "If eligible, a link will arrive in your inbox."}


class Code(BaseModel):
    token: str


class Reset(Code):
    password: SecretStr
    confirm: SecretStr


def consume(db, x, kind):
    t = (
        db.query(Token)
        .filter_by(kind=kind, digest=digest(x.token))
        .with_for_update()
        .first()
    )
    check(t and t.expires > now(), "Invalid or expired link.", 400)
    db.delete(t)
    return db.get(User, t.user_id)


@router.post("/auth/verify-email")
def verify(x: Code, db=Depends(database)):
    u = consume(db, x, "verify-email")
    u.verified = True
    db.commit()
    return {"message": "Verified. You can now sign in."}


@router.post("/auth/reset-password")
def reset(x: Reset, db=Depends(database)):
    u = consume(db, x, "reset-password")
    u.password = hashed(x.password, x.confirm)
    db.query(Token).filter_by(user_id=u.id).delete()
    db.commit()
    return {"message": "Password updated. Sign in again."}


@router.get("/auth/google/start")
async def google(request: Request):
    check(env("GOOGLE_CLIENT_ID"), "Google sign-in needs configuration", 503)
    return await oauth.google.authorize_redirect(
        request, origin + "/api/v1/auth/google/callback"
    )


@router.get("/auth/google/callback")
async def callback(request: Request, db=Depends(database)):
    info = (await oauth.google.authorize_access_token(request))["userinfo"]
    check(info.get("email_verified") is True and allowed_email(info["email"]))
    u = db.query(User).filter_by(google=info["sub"]).first()
    if not u:
        check(
            not db.query(User).filter_by(email=info["email"].lower()).first(),
            "Sign in using your existing method.",
            409,
        )
        u = User(
            email=info["email"].lower(),
            google=info["sub"],
            first=info.get("given_name", "Member"),
            last=info.get("family_name", ""),
            verified=True,
        )
        db.add(u)
        db.flush()
        db.add(Profile(user_id=u.id))
    check(u.active)
    response = RedirectResponse(origin + "/dashboard")
    issue(db, u, request, response)
    return response


@router.post("/auth/guest")
def guest(request: Request, response: Response, db=Depends(database)):
    check(development and env("ENABLE_GUEST") == "1", "Guest sessions disabled.", 403)
    u = User(
        first="Guest",
        last="Member",
        email=secrets.token_hex(20) + "@guest.invalid",
        verified=True,
    )
    db.add(u)
    db.flush()
    db.add(Profile(user_id=u.id))
    return issue(db, u, request, response)


class PasswordChange(BaseModel):
    existing: SecretStr
    password: SecretStr
    confirm: SecretStr


@router.post("/auth/change-password")
def change_password(
    x: PasswordChange, request: Request, db=Depends(database), u=Depends(current)
):
    limit("password:" + str(u.id), 6)
    db.refresh(u, with_for_update=True)
    try:
        valid = u.password and ph.verify(u.password, x.existing.get_secret_value())
    except VerifyMismatchError:
        valid = False
    check(valid, "Check your current password.", 403)
    check(x.existing != x.password, "Choose a different password.", 422)
    u.password = hashed(x.password, x.confirm)
    db.query(Token).filter(
        Token.user_id == u.id,
        Token.id != request.state.sid,
        Token.kind.in_(["login", "reset-password"]),
    ).delete()
    db.commit()
    return {"changed": True}
