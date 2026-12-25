from datetime import date, datetime, timedelta
from typing import Literal
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel, Field
from sqlalchemy import text

from auth import check, current
from db import (
    Entry,
    Item,
    Meal,
    Movement,
    Profile,
    Record,
    Set,
    Token,
    User,
    Workout,
    database,
    env,
)
from fitness import (
    Assessment,
    calculate,
    calculate_calorie_balance,
    calculate_goal_progress,
)

router = APIRouter()


def owned(db, u, model):
    return db.query(model).filter_by(user_id=u.id)


def fetch(q, i):
    obj = q.filter_by(id=i).first()
    check(obj, "No such record.", 404)
    return obj


def profile(db, u):
    return owned(db, u, Profile).one()


def today(db, u):
    return datetime.now(ZoneInfo(profile(db, u).details.get("zone", "UTC"))).date()


def records(db, u, kind):
    return owned(db, u, Record).filter_by(kind=kind).order_by(Record.id.desc())


def save(db, u, kind, data):
    row = Record(user_id=u.id, kind=kind, data=data)
    db.add(row)
    db.flush()
    return row


def user_info(db, u):
    p = profile(db, u)
    return dict(
        id=u.id,
        has_password=bool(u.password),
        first=u.first,
        last=u.last,
        email=u.email,
        phone=u.phone,
        role=u.role,
        profile=p.details,
        targets=p.targets,
        today=today(db, u),
        google=bool(env("GOOGLE_CLIENT_ID")),
        ai=bool(env("GEMINI_API_KEY")),
        spotify=bool(env("SPOTIFY_CLIENT_ID")),
    )


@router.get("/users/me")
@router.get("/users/profile")
def me(db=Depends(database), u=Depends(current)):
    return user_info(db, u)


class Name(BaseModel):
    first: str = Field(min_length=1, max_length=60)
    last: str = Field(min_length=1, max_length=60)
    phone: str = Field("", max_length=32)


@router.patch("/users/me")
def rename(x: Name, db=Depends(database), u=Depends(current)):
    u.first, u.last, u.phone = x.first, x.last, x.phone
    db.commit()
    return user_info(db, u)


@router.delete("/users/me")
def delete_account(db=Depends(database), u=Depends(current)):
    db.delete(u)
    db.commit()


@router.patch("/users/profile")
def onboard(x: Assessment, db=Depends(database), u=Depends(current)):
    p = profile(db, u)
    old = p.details.get("weight")
    p.details = x.model_dump(mode="json")
    p.targets = calculate(x)
    if old != x.weight:
        db.add(Entry(user_id=u.id, kind="weight", day=today(db, u), amount=x.weight))
    db.commit()
    return user_info(db, u)


@router.post("/fitness/bmi")
@router.post("/fitness/bmr")
@router.post("/fitness/tdee")
@router.post("/fitness/calorie-target")
@router.post("/fitness/macros")
def calculator(x: Assessment, u=Depends(current)):
    return calculate(x)


def daily(db, u, days=90):
    start = today(db, u) - timedelta(days=days - 1)
    return [
        dict(r._mapping)
        for r in db.execute(
            text(
                "SELECT * FROM vw_daily_fitness WHERE user_id=:uid AND day>=:start ORDER BY day"
            ),
            dict(uid=u.id, start=start),
        )
    ]


def summary(db, u):
    day = today(db, u)
    p = profile(db, u)
    history = daily(db, u, 365)
    values = dict.fromkeys(
        "steps water workouts seconds burned kcal protein carbs fat fiber".split(), 0
    )
    if history and history[-1]["day"] == day:
        values.update(history[-1])
    values = {
        k: round(float(v), 1) for k, v in values.items() if k not in ("day", "user_id")
    }
    if p.targets:
        values.update(
            calculate_calorie_balance(
                values["kcal"], p.targets["kcal"], p.targets["maintenance"]
            )
        )
        values["km"] = round(values["steps"] * p.details["height"] * 0.414 / 100000, 2)
    goals = []
    for g in records(db, u, "goals"):
        goals.append(
            dict(
                id=g.id,
                **g.data,
                progress=calculate_goal_progress(
                    values[g.data["metric"]], g.data["target"]
                ),
            )
        )
    badges = []
    for metric, target, title in [
        ("steps", 5000, "5K steps"),
        ("workouts", 1, "First workout"),
        ("water", 2000, "Two liters"),
        ("kcal", 1, "First meal"),
    ]:
        if any(h[metric] >= target for h in history):
            badges.append(title)
    active = {h["day"] for h in history if h["steps"] or h["workouts"]}
    streak = 0
    while day - timedelta(days=streak) in active:
        streak += 1
    return dict(
        values=values,
        history=history,
        goals=goals,
        badges=badges,
        streak=streak,
        entries=owned(db, u, Entry).order_by(Entry.id.desc()).limit(500).all(),
        notifications=records(db, u, "notifications").limit(30).all(),
    )


@router.get("/dashboard")
@router.get("/dashboard/summary")
@router.get("/progress/statistics")
@router.get("/steps/statistics")
@router.get("/steps/today")
@router.get("/nutrition/today")
@router.get("/achievements")
@router.get("/analytics")
def dashboard(db=Depends(database), u=Depends(current)):
    return summary(db, u)


@router.get("/steps/history")
@router.get("/progress/history")
@router.get("/water/history")
def history(db=Depends(database), u=Depends(current)):
    return owned(db, u, Entry).order_by(Entry.id.desc()).limit(1000).all()


class Reading(BaseModel):
    kind: Literal[
        "steps", "water", "sleep", "weight", "waist", "hips", "chest", "pulse"
    ] = "steps"
    amount: float = Field(gt=0, le=150000)
    day: date | None = None
    event_key: str | None = Field(None, max_length=80)


@router.post("/steps")
@router.post("/steps/sync")
@router.post("/water")
@router.post("/progress")
@router.post("/devices/{device_id}/sync")
def log(
    x: Reading,
    request: Request,
    device_id: int | None = None,
    db=Depends(database),
    u=Depends(current),
):
    d = x.day or today(db, u)
    check(d <= today(db, u), "Choose today or an earlier date.", 422)
    if device_id:
        fetch(records(db, u, "devices"), device_id)
        check(x.event_key, "Sync requires an event key.", 422)
    if "steps" in request.url.path:
        x.kind = "steps"
    if request.url.path.endswith("water"):
        x.kind = "water"
    check(
        x.amount
        <= {
            "steps": 150000,
            "water": 5000,
            "sleep": 24,
            "weight": 500,
            "pulse": 250,
        }.get(x.kind, 300)
        and (x.kind != "steps" or x.amount.is_integer()),
        "Value outside supported range.",
        422,
    )
    db.query(User).filter_by(id=u.id).with_for_update().one()
    q = owned(db, u, Entry)
    if x.event_key and q.filter_by(event_key=x.event_key).first():
        return {"duplicate": True}
    if x.kind == "steps" and not device_id:
        q.filter_by(day=d, kind="steps", event_key=None).delete()
    db.add(
        Entry(
            user_id=u.id,
            day=d,
            kind=x.kind,
            event_key=x.event_key,
            amount=x.amount,
            details={"device": device_id},
        )
    )
    db.commit()
    return {"saved": True}


@router.delete("/progress/{i}")
def remove(i: int, db=Depends(database), u=Depends(current)):
    db.delete(fetch(owned(db, u, Entry), i))
    db.commit()


class Goal(BaseModel):
    metric: Literal["water", "steps", "protein", "workouts"]
    target: float = Field(gt=0, le=150000)


@router.post("/goals")
@router.patch("/goals/{i}")
def goal(x: Goal, i: int | None = None, db=Depends(database), u=Depends(current)):
    g = fetch(records(db, u, "goals"), i) if i else save(db, u, "goals", x.model_dump())
    g.data = x.model_dump()
    db.commit()
    return g


@router.get("/goals")
def goals(db=Depends(database), u=Depends(current)):
    return summary(db, u)["goals"]


class Device(BaseModel):
    name: str = Field(min_length=1, max_length=120)


@router.post("/devices")
def device(x: Device, db=Depends(database), u=Depends(current)):
    r = save(db, u, "devices", x.model_dump())
    db.commit()
    return r


@router.get("/devices")
@router.get("/notifications")
@router.get("/reminders")
@router.get("/meal-plans")
@router.get("/workout-plans")
@router.get("/ai/history")
@router.get("/food-scans/history")
@router.get("/music/history")
def listing(request: Request, db=Depends(database), u=Depends(current)):
    return (
        records(db, u, request.url.path.removesuffix("/history").split("/")[-1])
        .limit(100)
        .all()
    )


@router.delete("/devices/{i}")
@router.delete("/goals/{i}")
@router.delete("/reminders/{i}")
@router.delete("/notifications/{i}")
@router.delete("/meal-plans/{i}")
@router.delete("/workout-plans/{i}")
def deletable(i: int, request: Request, db=Depends(database), u=Depends(current)):
    db.delete(fetch(records(db, u, request.url.path.split("/")[-2]), i))
    db.commit()


class Reminder(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    time: str = Field(pattern=r"^([01]\d|2[0-3]):[0-5]\d$")


@router.post("/reminders")
def remind(x: Reminder, db=Depends(database), u=Depends(current)):
    check(env("PULSE_RENDER_FREE") != "1", "Server reminders are unavailable on this test host.", 409)
    r = save(db, u, "reminders", x.model_dump())
    db.commit()
    return r


@router.get("/users/export")
def export(db=Depends(database), u=Depends(current)):
    return dict(
        account=user_info(db, u),
        events=owned(db, u, Entry).all(),
        records=owned(db, u, Record).all(),
        meals=owned(db, u, Meal).all(),
        items=db.query(Item).join(Meal).filter(Meal.user_id == u.id).all(),
        workouts=owned(db, u, Workout).all(),
        movements=db.query(Movement)
        .join(Workout)
        .filter(Workout.user_id == u.id)
        .all(),
        sets=db.query(Set)
        .join(Movement)
        .join(Workout)
        .filter(Workout.user_id == u.id)
        .all(),
    )


def admin(u=Depends(current)):
    check(u.role == "ADMIN", "Admin access required.", 403)
    return u


@router.get("/admin")
def overview(db=Depends(database), u=Depends(admin)):
    from auth import cache

    return dict(
        worker=bool(cache.get("worker:remind")),
        configured={
            k: all(env(n) for n in v)
            for k, v in {
                "Email": ["RESEND_API_KEY" if env("RESEND_API_KEY") else "SMTP_HOST", "MAIL_FROM"],
                "Google": ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET"],
                "Gemini": ["GEMINI_API_KEY"],
                "Spotify": ["SPOTIFY_CLIENT_ID", "SPOTIFY_CLIENT_SECRET"],
                "YouTube": ["YOUTUBE_API_KEY"],
                "Power BI": ["POWERBI_REPORT_URL"],
            }.items()
        },
        users=[
            dict(id=a.id, email=a.email, active=a.active, role=a.role)
            for a in db.query(User)
        ],
        sessions=db.query(Token).filter_by(kind="login").count(),
        scans=db.query(Record).filter_by(kind="food-scans").count(),
        messages=db.query(Record).filter_by(kind="ai").count(),
        audit=db.query(Record)
        .filter_by(kind="audit")
        .order_by(Record.id.desc())
        .limit(100)
        .all(),
    )


@router.patch("/admin/users/{i}")
def moderate(i: int, active: bool, db=Depends(database), u=Depends(admin)):
    a = fetch(db.query(User), i)
    check(a.role != "ADMIN", "Protected account", 403)
    a.active = active
    owned(db, a, Token).delete()
    save(db, u, "audit", dict(account=i, active=active))
    db.commit()


@router.post("/steps/import")
def import_steps(
    rows: list[Reading],
    source: Literal["csv", "healthkit", "healthconnect"] = "csv",
    db=Depends(database),
    u=Depends(current),
):
    check(0 < len(rows) <= 366, "Import 1–366 daily totals.", 422)
    day = today(db, u)
    db.query(User).filter_by(id=u.id).with_for_update().one()
    for r in rows:
        check(
            r.day and r.day <= day and r.amount.is_integer(),
            "Invalid day or step total.",
            422,
        )
        key = source + ":" + str(r.day)
        obj = owned(db, u, Entry).filter_by(event_key=key).first()
        if obj:
            obj.amount = r.amount
        else:
            db.add(
                Entry(
                    user_id=u.id,
                    kind="steps",
                    amount=r.amount,
                    day=r.day,
                    event_key=key,
                    details={"source": source},
                )
            )
    db.commit()
    return dict(imported=len(rows))


class CatalogItem(BaseModel):
    name: str = Field(min_length=2, max_length=80)


class FoodEdit(CatalogItem):
    kcal: float = Field(ge=0, le=950)
    protein: float = Field(ge=0, le=100)
    carbs: float = Field(ge=0, le=100)
    fat: float = Field(ge=0, le=100)
    fiber: float = Field(ge=0, le=100)
    source: str = Field(min_length=3, max_length=80)


class MoveEdit(CatalogItem):
    muscle: str = Field(min_length=1, max_length=40)
    location: Literal["Home", "Gym"]
    instructions: str = Field(min_length=5, max_length=1000)


@router.post("/admin/foods")
def catalog_food(x: FoodEdit, db=Depends(database), u=Depends(admin)):
    from db import Food

    name = (x.name + " · " + x.source)[:100]
    row = db.query(Food).filter_by(name=name).first() or Food(name=name)
    row.nutrients = x.model_dump(exclude={"name", "source"})
    db.add(row)
    save(db, u, "audit", dict(food=name))
    db.commit()
    return row


@router.post("/admin/exercises")
def catalog_exercise(x: MoveEdit, db=Depends(database), u=Depends(admin)):
    from db import Exercise

    row = db.query(Exercise).filter_by(name=x.name).first() or Exercise(name=x.name)
    row.details = x.model_dump(exclude={"name"})
    db.add(row)
    save(db, u, "audit", dict(exercise=x.name))
    db.commit()
    return row
