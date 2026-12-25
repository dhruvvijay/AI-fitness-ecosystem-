from datetime import datetime
from zoneinfo import ZoneInfo

from celery import Celery

from db import Profile, Record, Session, env

worker = Celery("pulse", broker=env("REDIS_URL", "redis://localhost/0"))
worker.conf.beat_schedule = {"reminders": {"task": "jobs.remind", "schedule": 30.0}}


@worker.task(autoretry_for=(Exception,), retry_backoff=True, max_retries=3)
def remind():
    from auth import cache

    cache.set("worker:remind", 1, ex=150)
    with Session() as db:
        for r, p in (
            db.query(Record, Profile)
            .join(Profile, Profile.user_id == Record.user_id)
            .filter(Record.kind == "reminders")
            .with_for_update()
        ):
            d = datetime.now(ZoneInfo(p.details.get("zone", "UTC")))
            if r.data["time"] != d.strftime("%H:%M") or r.data.get("last") == str(
                d.date()
            ):
                continue
            r.data = {**r.data, "last": str(d.date())}
            db.add(
                Record(
                    user_id=r.user_id,
                    kind="notifications",
                    data=dict(name=r.data["name"]),
                )
            )
        db.commit()


worker.conf.beat_schedule["weekly"] = {"task": "jobs.weekly_digest", "schedule": 900.0}


@worker.task
def weekly_digest():
    from auth import mail_configured
    if not mail_configured():
        return
    with Session() as db:
        ids = [i for (i,) in db.query(Record.id).filter_by(kind="weekly-email")]
    for i in ids:
        send_digest.delay(i)


@worker.task(autoretry_for=(OSError,), retry_backoff=True, max_retries=3)
def send_digest(preference_id):
    from datetime import timedelta
    from email.message import EmailMessage
    from db import User
    from auth import deliver, origin
    from core import daily

    from auth import mail_configured
    if not mail_configured():
        return
    with Session() as db:
        pref = (
            db.query(Record)
            .filter_by(id=preference_id, kind="weekly-email")
            .with_for_update()
            .first()
        )
        if not pref or not pref.data.get("enabled"):
            return
        u = db.get(User, pref.user_id)
        if (
            not u
            or not u.active
            or not u.verified
            or u.email.endswith("@guest.invalid")
        ):
            return
        p = db.query(Profile).filter_by(user_id=u.id).one()
        local = datetime.now(ZoneInfo(p.details.get("zone", "UTC")))
        monday = local.date()
        if (
            local.weekday() != 0
            or local.hour < 8
            or pref.data.get("last") == str(monday)
        ):
            return
        rows = [
            d
            for d in daily(db, u, 8)
            if monday - timedelta(days=7) <= d["day"] < monday
        ]
        if not rows:
            return
        steps = sum(int(r["steps"]) for r in rows)
        workouts = sum(int(r["workouts"]) for r in rows)
        msg = EmailMessage()
        msg["From"] = env("MAIL_FROM")
        msg["To"] = u.email
        msg["Subject"] = "Your PulseFit week"
        msg.set_content(
            f"Week of {monday - timedelta(days=7)}\nSteps logged · {steps:,}\nCompleted workouts · {workouts}\n\nSee your progress at {origin}/progress\nStop weekly emails in Settings at {origin}/settings"
        )
        deliver(msg)
        pref.data = {**pref.data, "last": str(monday)}
        db.commit()
