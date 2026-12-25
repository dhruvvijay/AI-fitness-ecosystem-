import importlib
import httpx
import pytest
import secrets
from fastapi.testclient import TestClient
from managed import configure
import auth


def settings():
    return dict(APP_URL="https://pulsefit.example.org", SECRET_KEY=secrets.token_urlsafe(40),
                MYSQL_URL="mysql://pulse:dummy@db/pulse", REDIS_URL="redis://:dummy@cache/0",
                MAIL_FROM="sender@example.org", RESEND_API_KEY="dummy", GEMINI_API_KEY="dummy")


def test_managed_configuration():
    e = settings()
    configure(e)
    assert e["DATABASE_URL"] == "mysql+pymysql://pulse:dummy@db/pulse"
    for k, v in [("ENABLE_GUEST", "1"), ("PREVIEW_PASSWORD_LOGIN", "1"),
                 ("APP_URL", "https://a--preview.chatgpt.site"), ("APP_URL", "http://example.org"),
                 ("REDIS_URL", ""), ("GEMINI_API_KEY", ""), ("RESEND_API_KEY", ""),
                 ("SMTP_HOST", "smtp.example.org"), ("MAIL_FROM", ""), ("SECRET_KEY", "short")]:
        with pytest.raises(ValueError):
            configure({**settings(), k:v})


def test_verification_delivery(monkeypatch):
    for name, value in settings().items():
        monkeypatch.setenv(name, value)
    monkeypatch.setattr(auth, "origin", settings()["APP_URL"])
    def capture(url, **kwargs):
        assert url == "https://api.resend.com/emails"
        assert kwargs["headers"]["Authorization"] == "Bearer dummy"
        assert kwargs["follow_redirects"] is False
        msg = kwargs["json"]
        assert msg["to"] == ["test@example.org"]
        assert "https://pulsefit.example.org/verify-email#sample" in msg["text"]
        return httpx.Response(200)
    monkeypatch.setattr(httpx, "post", capture)
    auth.mail("test@example.org", "verify-email", "sample")
    monkeypatch.setattr(httpx, "post", lambda *a, **k: httpx.Response(403))
    with pytest.raises(OSError, match="rejected"):
        auth.mail("test@example.org", "reset-password", "sample")


def test_hosted_routes():
    from pathlib import Path
    if not (Path(__file__).resolve().parents[1] / "frontend/dist/index.html").exists():
        pytest.skip("Build the web client first")
    client = TestClient(importlib.import_module("hosted").app)
    for path in ["/", "/verify-email", "/reset-password", "/settings"]:
        assert "PulseFit" in client.get(path).text
    for path in ["/api/missing", "/assets/no.js", "/.env"]:
        assert client.get(path).status_code == 404
    assert client.get("/api/v1/health").json() == {"database": True, "redis": True}
    assert client.get("/privacypolicy.html").status_code == 200


def test_free_render_configuration(monkeypatch):
    e = dict(settings(), PULSE_RENDER_FREE="1", REDIS_URL="redis://red-example:6379",
             PULSE_OWNER_EMAIL="owner@example.org", DATABASE_URL="postgresql://user:pw@ep-test.eu.neon.tech/neondb?sslmode=require",
             RENDER_EXTERNAL_URL="https://pulsefit-test.onrender.com")
    del e["GEMINI_API_KEY"]
    configure(e)
    assert e["APP_URL"] == e["RENDER_EXTERNAL_URL"]
    assert "sslmode=verify-full" in e["DATABASE_URL"]
    for key, value in [("REDIS_URL","redis://public.example.org:6379"),
                       ("PULSE_OWNER_EMAIL",""), ("DATABASE_URL",""),
                       ("PULSE_ROLE","worker"), ("MYSQL_URL","mysql://user:pw@host/db?ssl_disabled=true"),
                       ("RENDER_EXTERNAL_URL","http://localhost"), ("RESEND_API_KEY","")]:
        candidate = {**e, key:value}
        if key == "MYSQL_URL":
            candidate.pop("DATABASE_URL")
        with pytest.raises(ValueError):
            configure(candidate)
    monkeypatch.setenv("PULSE_RENDER_FREE","1")
    monkeypatch.setenv("PULSE_OWNER_EMAIL",e["PULSE_OWNER_EMAIL"])
    assert auth.allowed_email("Owner@example.org")
    assert not auth.allowed_email("other@example.org")
    from main import app
    c = TestClient(app, headers={"X-Pulse":"1"})
    assert c.get("/api/v1/config").json()["scheduled"] is False
    response = c.post("/api/v1/auth/register",json=dict(
        email="other@example.org",first="Test",last="User",terms=True,
        password="example-test-password",confirm="example-test-password"))
    assert response.status_code == 403
