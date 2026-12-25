"""Managed host entry point. Validate settings before importing application code."""
import os
import re
import sys
from urllib.parse import urlsplit


def configure(e):
    free = e.get("PULSE_RENDER_FREE") == "1"
    if free:
        e["APP_URL"] = e.get("RENDER_EXTERNAL_URL", "")
        if not re.fullmatch(r"[^@\s<>]+@[^@\s<>]+\.[^@\s<>]+", e.get("PULSE_OWNER_EMAIL", "")):
            raise ValueError("Set one owner email")
        if not e.get("RESEND_API_KEY"):
            raise ValueError("Configure HTTPS mail")
        if e.get("PULSE_ROLE", "web") != "web" or e.get("GOOGLE_CLIENT_ID"):
            raise ValueError("Free staging only supports the web service and email login")
    origin = e.get("APP_URL", "")
    url = urlsplit(origin)
    host = url.hostname or ""
    if (origin != "https://" + host or "." not in host or
            not re.fullmatch(r"[a-z0-9.-]+", host) or
            host.endswith(("preview.chatgpt.site", ".localhost", ".local", ".invalid"))):
        raise ValueError("APP_URL must be a permanent HTTPS origin without a path")
    for key in ("PRIVATE_DEVELOPMENT", "ENABLE_GUEST", "PREVIEW_PASSWORD_LOGIN"):
        if e.get(key, "0") != "0":
            raise ValueError("Remove " + key)
    if len(e.get("SECRET_KEY", "")) < 32 or len(set(e["SECRET_KEY"])) < 10:
        raise ValueError("Generate a random SECRET_KEY")
    db = e.get("DATABASE_URL") or e.get("MYSQL_URL", "")
    if db.startswith("mysql://"):
        db = "mysql+pymysql://" + db[len("mysql://"):]
    if free:
        # Accept the direct Neon URL. Replace provider query options with verified TLS.
        pg = urlsplit(db)
        if (pg.scheme not in ("postgresql", "postgresql+psycopg") or not pg.hostname
                or not pg.hostname.endswith(".neon.tech") or not pg.username
                or not pg.password or pg.fragment or not re.fullmatch(r"/[a-zA-Z0-9_-]+",pg.path)):
            raise ValueError("Set DATABASE_URL to a direct Neon PostgreSQL URL")
        db = "postgresql+psycopg://" + pg.netloc + pg.path
    for key, value, schemes in [
        ("DATABASE_URL", db, ("postgresql+psycopg",) if free else ("mysql+pymysql",)),
        ("REDIS_URL", e.get("REDIS_URL", ""), ("redis", "rediss")),
    ]:
        u = urlsplit(value)
        # Render private Key Value connections use an internal red-* service name.
        private_cache = (free and key == "REDIS_URL" and u.scheme == "redis"
                         and re.fullmatch(r"red-[a-z0-9-]+", u.hostname or "")
                         and u.port == 6379)
        if free and (u.query or u.fragment):
            raise ValueError("Use a plain service URI without query options")
        if u.scheme not in schemes or not u.hostname or not (u.password or private_cache):
            raise ValueError("Configure authenticated private " + key)
    if not urlsplit(db).path.strip("/"):
        raise ValueError("Missing database name")
    if free:
        db += "?sslmode=verify-full&sslrootcert=/etc/ssl/certs/ca-certificates.crt&channel_binding=require"
    e["DATABASE_URL"] = db
    if not re.fullmatch(r"[^@\s<>]+@[^@\s<>]+\.[^@\s<>]+", e.get("MAIL_FROM", "")):
        raise ValueError("Set MAIL_FROM to a verified sender address")
    if bool(e.get("SMTP_HOST")) == bool(e.get("RESEND_API_KEY")):
        raise ValueError("Choose exactly one of SMTP_HOST or RESEND_API_KEY")
    if e.get("SMTP_HOST"):
        if not (e.get("SMTP_USER") and e.get("SMTP_PASSWORD") and
                0 < int(e.get("SMTP_PORT", "587")) <= 65535):
            raise ValueError("Configure authenticated SMTP")
    if not free and not e.get("GEMINI_API_KEY"):
        raise ValueError("Set GEMINI_API_KEY for the connected AI release")


if __name__ == "__main__":
    configure(os.environ)
    role = os.getenv("PULSE_ROLE", "web")
    commands = {
        "web": ["uvicorn", "hosted:app", "--host", "0.0.0.0", "--port",
                os.getenv("PORT", "8090"), "--no-access-log"],
        "worker": ["celery", "-A", "jobs:worker", "worker", "-B", "--concurrency=1",
                   "--schedule=/tmp/pulsefit-beat", "--loglevel=WARNING"],
    }
    if role == "migrate" or os.getenv("PULSE_RENDER_FREE") == "1":
        import subprocess
        subprocess.run([sys.executable, "-m", "alembic", "upgrade", "head"], check=True)
        subprocess.run([sys.executable, "seed.py"], check=True)
        if role == "migrate":
            sys.exit(0)
    if role in commands:
        os.execv(sys.executable, [sys.executable, "-m", *commands[role]])
    else:
        raise ValueError("Unknown PULSE_ROLE")
