import secrets
from io import BytesIO

import pytest
from fastapi.testclient import TestClient
from PIL import Image
from sqlalchemy import text

import auth
import nutrition
from db import Meal, Session, Token, User, now
from fitness import *
from main import app

P = "/api/v1/"


def test_formulas():
    assert calculate_bmi(72, 180) == 22.2
    assert calculate_bmr(72, 180, 30, "Male") == 1700
    assert calculate_bmr(72, 180, 30, "Female") == 1534
    assert calculate_tdee(1700, "Sedentary") == 2040
    assert calculate_maintenance_calories(1700, "Lightly active") == 2338
    assert calculate_target_calories(2000, "Lose weight", 25, 1600) == 1800
    assert calculate_target_calories(2000, "Lose weight", 18, 1600) == 2000
    assert calculate_target_calories(2000, "Gain muscle", 25, 1600) == 2200
    assert calculate_macro_targets(2000) == dict(protein=125, carbs=225, fat=67)
    assert calculate_calorie_balance(1000, 2000, 2200) == dict(
        remaining=1000, balance=-1200
    )
    assert calculate_goal_progress(200, 100) == 100
    assert estimate_activity_calories(70, 60) == 220


@pytest.fixture
def accounts(monkeypatch):
    out = {}
    monkeypatch.setattr(auth, "mail", lambda email, kind, raw: out.update({email: raw}))
    clients = []
    try:
        for i in range(2):
            c = TestClient(
                app, headers={"X-Pulse": "1"}, client=(secrets.token_hex(8), 4000)
            )
            email = secrets.token_hex(8) + "@example.org"
            pw = secrets.token_urlsafe(24)
            x = dict(
                email=email,
                password=pw,
                confirm=pw,
                terms=True,
                first="Test",
                last="Member",
            )
            clients.append((c, x, out))
            assert c.post(P + "auth/register", json=x).is_success
            assert c.post(P + "auth/login", json=x).status_code == 403
            assert c.post(
                P + "auth/verify-email", json=dict(token=out[email])
            ).is_success
            assert (
                c.post(P + "auth/verify-email", json=dict(token=out[email])).status_code
                == 400
            )
            assert c.post(P + "auth/login", json=x).is_success
        yield clients
    finally:
        with Session.begin() as db:
            db.query(User).filter(
                User.email.in_([x["email"] for c, x, o in clients])
            ).delete()


def test_security(accounts):
    c, x, out = accounts[0]
    assert c.post(P + "auth/login", json={**x, "password": "bad"}).status_code == 401
    old = c.cookies["refresh"]
    assert c.post(P + "auth/refresh").is_success and c.cookies["refresh"] != old
    assert c.get(P + "admin").status_code == 403
    assert c.post(P + "auth/forgot-password", json=x).is_success
    r = {**x, "token": out[x["email"]]}
    assert c.post(P + "auth/reset-password", json=r).is_success
    assert c.post(P + "auth/reset-password", json=r).status_code == 400
    assert c.get(P + "dashboard").status_code == 401
    assert c.post(P + "auth/login", json=x).is_success
    with Session.begin() as db:
        db.query(Token).filter_by(digest=auth.digest(c.cookies["refresh"])).update(
            {"expires": now().replace(microsecond=0)}
        )
    assert c.get(P + "dashboard").status_code == 401
    assert TestClient(app).post(P + "auth/login", json=x).status_code == 403


def test_journey(accounts, monkeypatch):
    c, x, _ = accounts[0]
    other = accounts[1][0]
    a = dict(
        birth="1995-02-01",
        weight=72,
        height=180,
        sex="Male",
        activity="Lightly active",
        goal="Gain muscle",
    )
    assert (
        c.patch(P + "users/profile", json={**a, "birth": str(date.today())}).status_code
        == 422
    )
    profile = c.patch(P + "users/profile", json=a).json()
    assert profile["targets"]["bmi"] == 22.2

    def post(path, **data):
        r = c.post(P + path, json=data)
        assert r.is_success, r.text
        return r.json()

    post("steps", amount=3300)
    post("steps", amount=3456)
    device = post("devices", name="test")
    for i in range(2):
        assert bool(
            post("devices/%s/sync" % device["id"], amount=4000, event_key="a").get(
                "duplicate"
            )
        ) == bool(i)
    post("water", amount=300)
    post("goals", metric="workouts", target=1)
    assert c.get(P + "foods/search?q=bananas").json()
    meal = dict(name="Lunch", items=[dict(food_id=173944, grams=100)])
    m = post("meals", **meal)
    path = P + "meals/" + str(m["id"])
    assert other.delete(path).status_code == 404
    assert other.patch(path, json=meal).status_code == 404
    assert (
        c.patch(
            path, json={**meal, "items": meal["items"] + [dict(food_id=-1, grams=1)]}
        ).status_code
        == 404
    )
    assert c.get(P + "nutrition/history").json()[0]["items"][0]["grams"] == 100
    assert c.patch(path, json={**meal, "name": "Snack"}).is_success
    assert c.delete(path).is_success
    buf = BytesIO()
    Image.new("RGB", (10, 10)).save(buf, "PNG")
    monkeypatch.setattr(
        nutrition,
        "ask",
        lambda p, image=None: (
            [dict(food="Bananas, raw", grams=150, uncertainty="Check size")]
            if image
            else dict(answer="Mocked")
        ),
    )
    scan = c.post(
        P + "food-scans/analyze", files={"file": ("b.png", buf.getvalue())}
    ).json()
    post(f"food-scans/{scan['id']}/confirm", **meal)
    assert len(post("meal-plans/generate?days=7")["data"]["menu"]) == 28
    w = post("workouts/start", **post("workout-plans/generate")["data"]["days"][0])
    data = dict(seconds=300, sets=[dict(exercise_id=w["routine"][0], reps=10, kg=0)])
    path = "workouts/" + str(w["id"])
    assert other.patch(P + path, json=data).status_code == 404
    assert c.patch(P + path, json=data).is_success
    post(path + "/complete", **data)
    assert c.get(P + "workouts/history").json()[0]["sets"][0]["reps"] == 10
    d = c.get(P + "dashboard").json()
    assert (
        d["values"]["steps"] == 4000
        and d["values"]["kcal"] == 89
        and d["values"]["protein"] == 1.1
        and d["values"]["water"] == 300
    )
    assert d["goals"][0]["progress"] == 100 and "First workout" in d["badges"]
    with Session() as db:
        uid = db.query(User).filter_by(email=x["email"]).one().id
        expected = {
            "daily_fitness": ("steps", 4000),
            "weekly_fitness": ("water", 300),
            "monthly_fitness": ("workouts", 1),
            "calorie_summary": ("kcal", 89),
            "nutrition_summary": ("kcal", 89),
            "protein_intake": ("protein", 1.09),
            "step_activity": ("steps", 4000),
            "workout_summary": ("seconds", 300),
            "weight_progress": ("weight", 72),
            "goal_completion": ("completed", 1),
            "water_intake": ("water", 300),
            "user_activity": ("user_id", uid),
        }
        for view, (field, value) in expected.items():
            row = (
                db.execute(
                    text(f"select * from vw_{view} where user_id=:uid"), dict(uid=uid)
                )
                .mappings()
                .one()
            )
            assert float(row[field]) == pytest.approx(value), view

    def coach(prompt):
        assert '"steps": 4000.0' in prompt and '"kcal": 89.0' in prompt
        assert x["email"] not in prompt
        return {"answer": "Mocked"}

    monkeypatch.setattr(nutrition, "ask", coach)
    assert post("ai/chat", message="How am I doing?")["data"]["answer"] == "Mocked"
    assert c.get(P + "users/export").is_success
    assert not other.get(P + "dashboard").json()["history"]
    post("auth/logout")
    assert c.get(P + "dashboard").status_code == 401
    post("auth/login", **x)
    assert c.get(P + "dashboard").json() == d


def test_plans_admin_and_reminders(accounts, monkeypatch):
    from datetime import datetime, timezone

    from db import Entry, Record
    from jobs import remind

    c, x, _ = accounts[0]
    a = dict(
        birth="1995-02-01",
        weight=72,
        height=180,
        sex="Male",
        activity="Lightly active",
        goal="Gain muscle",
    )
    assert c.patch(P + "users/profile", json=a).is_success

    def post(path, **d):
        r = c.post(P + path, json=d)
        assert r.is_success, r.text
        return r.json()

    monkeypatch.setattr(
        nutrition, "ask", lambda p: {"days": [{"fruit": 171711, "protein": 172421}]}
    )
    plan = post("meal-plans/generate?ai=true")
    assert plan["data"]["ai"]
    assert c.patch(
        P + "meal-plans/" + str(plan["id"]),
        json=dict(
            index=0,
            meal=dict(name="Breakfast", items=[dict(food_id=173944, grams=120)]),
        ),
    ).is_success
    assert c.post(P + "workout-plans/generate?ai=true").status_code == 502
    monkeypatch.setattr(nutrition, "ask", lambda p: {"days": [[1, 2, 3, 4, 5]] * 3})
    routine = post("workout-plans/generate?ai=true")
    assert c.patch(
        P + "workout-plans/" + str(routine["id"]), json=routine["data"]
    ).is_success
    assert c.patch(P + "users/profile", json={**a, "allergies": "nuts"}).is_success
    assert c.post(P + "meal-plans/generate").status_code == 422
    day = c.get(P + "users/me").json()["today"]
    for source, steps in [("csv", 1000), ("healthkit", 3000), ("healthconnect", 2700)]:
        for amount in [steps + 150, steps]:
            assert c.post(
                P + "steps/import?source=" + source,
                json=[{"amount": amount, "day": day}],
            ).is_success
    assert c.get(P + "dashboard").json()["values"]["steps"] == 3000
    assert (
        c.post(
            P + "steps/import?source=other", json=[{"amount": 1, "day": day}]
        ).status_code
        == 422
    )
    post("reminders", name="Stretch", time=datetime.now(timezone.utc).strftime("%H:%M"))
    remind()
    remind()
    assert len(c.get(P + "notifications").json()) == 1
    with Session.begin() as db:
        u = db.query(User).filter_by(email=x["email"]).one()
        assert db.query(Entry).filter_by(user_id=u.id, kind="steps").count() == 3
        u.role = "ADMIN"
    assert c.get(P + "admin").is_success
    assert accounts[1][0].get(P + "admin").status_code == 403
    assert c.delete(P + "users/me").is_success
    with Session() as db:
        assert not db.query(Record).filter_by(user_id=u.id).count()


def test_foreign_key():
    from sqlalchemy.exc import IntegrityError

    with pytest.raises(IntegrityError):
        with Session.begin() as db:
            db.add(Meal(user_id=-1, day=date.today(), name="Invalid owner"))


def test_provider_checks(accounts, monkeypatch):
    from unittest.mock import AsyncMock
    import integrations

    c, x, _ = accounts[0]
    identity = dict(sub="synthetic", email_verified=False, email=x["email"])
    exchange = AsyncMock(return_value=dict(userinfo=identity))
    monkeypatch.setattr(auth.oauth.google, "authorize_access_token", exchange)
    assert c.get(P + "auth/google/callback").status_code == 401
    identity["email_verified"] = True
    assert c.get(P + "auth/google/callback").status_code == 409
    assert (
        c.get(
            P + "integrations/spotify/callback?state=invalid&code=invalid"
        ).status_code
        == 403
    )
    assert not c.get(P + "music").json()["connected"]
    assert c.post(P + "music/play").status_code == 409
    assert (
        c.post(
            P + "food-scans/analyze", files={"file": ("a.png", b"not image data")}
        ).status_code
        == 422
    )


def test_guest_and_websocket(monkeypatch):
    monkeypatch.setenv("ENABLE_GUEST", "1")
    c = TestClient(app, headers={"X-Pulse": "1"})
    assert c.post(P + "auth/guest").is_success
    from db import Record
    from time import sleep

    try:
        with c.websocket_connect(P + "events", headers={"origin": auth.origin}) as ws:
            sleep(0.1)
            with Session.begin() as db:
                u = (
                    db.query(Token)
                    .filter_by(digest=auth.digest(c.cookies["refresh"]))
                    .one()
                )
                db.add(
                    Record(
                        user_id=u.user_id,
                        kind="notifications",
                        data={"name": "Stretch"},
                    )
                )
            ws.send_text("update")
            assert ws.receive_json()["name"] == "Stretch"
    finally:
        c.delete(P + "users/me")


def test_private_preview_password_session(monkeypatch):
    monkeypatch.setattr(auth, "mail", lambda *args: None)
    monkeypatch.setenv("PRIVATE_DEVELOPMENT", "1")
    monkeypatch.setenv("PREVIEW_PASSWORD_LOGIN", "1")
    monkeypatch.delenv("SMTP_HOST", raising=False)
    c = TestClient(app, headers={"X-Pulse": "1"})
    password = secrets.token_urlsafe(20)
    data = dict(
        email=secrets.token_hex(10) + "@example.org",
        password=password,
        confirm=password,
        terms=True,
        first="Preview",
        last="Test",
    )
    try:
        assert c.post(P + "auth/register", json=data).is_success
        assert (
            c.post(P + "auth/login", json={**data, "password": "incorrect"}).status_code
            == 401
        )
        assert c.post(P + "auth/login", json=data).is_success
        assert c.get(P + "users/me").is_success
        assert c.post(P + "auth/refresh").is_success
        with Session() as db:
            u = db.query(User).filter_by(email=data["email"]).one()
            assert not u.verified
        monkeypatch.setenv("SMTP_HOST", "smtp.example.org")
        assert c.get(P + "users/me").status_code == 401
        assert c.post(P + "auth/refresh").status_code == 401
        assert c.post(P + "auth/login", json=data).status_code == 403
    finally:
        with Session.begin() as db:
            db.query(User).filter_by(email=data["email"]).delete()


def test_mobile_sessions(accounts):
    browser, login, _ = accounts[0]
    headers = {
        "X-Pulse": "1",
        "X-Pulse-Client": "native",
        "Origin": "https://localhost",
        "Sec-Fetch-Site": "cross-site",
    }
    c = TestClient(app, headers=headers, client=(secrets.token_hex(8), 4000))
    assert browser.get(P + "dashboard", headers=headers).status_code == 403
    assert (
        c.post(
            P + "auth/login", json=login, headers={"Origin": "https://other.example"}
        ).status_code
        == 403
    )
    r = c.post(P + "auth/login", json=login)
    assert r.is_success and "set-cookie" not in r.headers
    tokens = r.json()

    def use(key):
        c.headers["Authorization"] = "Bearer " + key

    use(tokens["access"])
    assert c.get(P + "dashboard").is_success
    use(tokens["refresh"])
    new = c.post(P + "auth/refresh")
    assert new.is_success and new.json()["refresh"] != tokens["refresh"]
    assert c.post(P + "auth/refresh").status_code == 401
    use(new.json()["access"])
    assert c.post(P + "auth/logout").is_success
    assert c.get(P + "dashboard").status_code == 401


def test_import_review_and_repeat(accounts):
    c, x, _ = accounts[0]
    other = accounts[1][0]
    profile = c.patch(
        P + "users/profile",
        json=dict(
            birth="1995-02-01",
            weight=72,
            height=180,
            sex="Male",
            activity="Lightly active",
            goal="Gain muscle",
        ),
    ).json()
    today = profile["today"]
    row = dict(
        steps=8700,
        water=500,
        weight=75,
        meals=[dict(name="Bananas, raw", grams=100, kcal=88888)],
        sets=[dict(name="Chair squat", reps=12, seconds=60, kg=0)],
    )
    url = P + "journal/import"
    backup = dict(days={today: row}, goal=8000)
    before = c.post(url, json=backup)
    assert before.is_success, before.text
    assert before.json()["skipped"] == dict(weight=1)
    assert c.get(P + "dashboard").json()["values"]["steps"] == 0
    row["sets"][0]["name"] = "unknown"
    assert c.post(url + "?preview=false", json=backup).status_code == 422
    assert c.get(P + "dashboard").json()["values"]["kcal"] == 0
    row["sets"][0]["name"] = "Chair squat"
    assert (
        c.post(url + "?preview=false", json=backup).json()["added"]
        == before.json()["added"]
    )
    assert not c.post(url + "?preview=false", json=backup).json()["added"]
    current = c.get(P + "progress/weekly").json()["current"]
    assert (
        current["goals"] == 1
        and current["workouts"] == 1
        and current["kcal"] == 89
        and current["water"] == 500
    )
    assert other.get(P + "progress/weekly").json()["current"]["steps"] == 0


def test_change_signal_and_password(accounts):
    c, x, _ = accounts[0]
    other = accounts[1][0]
    session = TestClient(app, headers={"X-Pulse": "1"})
    assert session.post(P + "auth/login", json=x).is_success
    before = session.get(P + "changes").json()
    separate = other.get(P + "changes").json()
    c.post(P + "steps", json=dict(amount=6200)).raise_for_status()
    assert session.get(P + "changes").json()["revision"] > before["revision"]
    assert session.get(P + "dashboard").json()["values"]["steps"] == 6200
    assert other.get(P + "changes").json() == separate
    password = secrets.token_urlsafe(22)
    data = dict(existing="wrong", password=password, confirm=password)
    assert c.post(P + "auth/change-password", json=data).status_code == 403
    data["existing"] = x["password"]
    assert c.post(P + "auth/change-password", json=data).is_success
    assert c.get(P + "users/me").is_success
    assert session.get(P + "users/me").status_code == 401
    assert session.post(P + "auth/login", json=x).status_code == 401
    assert session.post(P + "auth/login", json={**x, "password": password}).is_success


def test_live_swap(accounts):
    c, x, _ = accounts[0]
    other = accounts[1][0]
    c.patch(
        P + "users/profile",
        json=dict(
            birth="1995-02-01",
            weight=72,
            height=180,
            sex="Male",
            activity="Lightly active",
            goal="Gain muscle",
        ),
    ).raise_for_status()
    a, b = [m["id"] for m in c.get(P + "exercises").json()[:2]]
    w = c.post(P + "workouts/start", json={"name": "Test", "ids": [a]}).json()
    url = P + "workouts/" + str(w["id"])
    data = {"old_id": a, "new_id": b}
    assert other.post(url + "/replace", json=data).status_code == 404
    assert c.post(url + "/replace", json=data).json()["routine"] == [b]
    c.patch(
        url, json={"seconds": 90, "sets": [{"exercise_id": b, "kg": 5, "reps": 8}]}
    ).raise_for_status()
    assert c.post(url + "/replace", json={"old_id": b, "new_id": a}).status_code == 409


def test_digest_opt_in(accounts, monkeypatch):
    import jobs
    from db import Record, Entry
    from datetime import datetime, timedelta, timezone

    c, x, _ = accounts[0]
    sent = []
    monkeypatch.setattr(auth, "deliver", lambda msg: sent.append(msg))
    monkeypatch.delenv("SMTP_HOST", raising=False)
    url = P + "preferences/weekly"
    assert c.post(url, json={"enabled": True}).status_code == 409
    monkeypatch.setenv("SMTP_HOST", "mock.invalid")
    monkeypatch.setenv("MAIL_FROM", "test@example.org")

    class Monday(datetime):
        @classmethod
        def now(cls, tz=None):
            d = datetime.now(timezone.utc)
            return (d + timedelta(days=(-d.weekday()) % 7)).replace(hour=10)

    monkeypatch.setattr(jobs, "datetime", Monday)
    c.post(url, json={"enabled": True}).raise_for_status()
    assert c.get(url).json()["enabled"]
    with Session.begin() as db:
        u = db.query(User).filter_by(email=x["email"]).one()
        pref = db.query(Record).filter_by(user_id=u.id, kind="weekly-email").one()
        db.add(
            Entry(
                user_id=u.id,
                day=Monday.now().date() - timedelta(days=7),
                kind="steps",
                amount=200,
            )
        )
    jobs.send_digest(pref.id)
    jobs.send_digest(pref.id)
    assert (
        len(sent) == 1
        and sent[0]["To"] == x["email"]
        and "200" in sent[0].get_content()
    )
    c.post(url, json={"enabled": False}).raise_for_status()
    assert not c.get(url).json()["enabled"]
