"""Import offline backups into the authenticated user's existing reporting tables."""

from collections import defaultdict
from datetime import date, timedelta
from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field, ConfigDict
from sqlalchemy import select

from auth import check, current, mail_configured
from core import today, profile, owned, daily
from db import database, User, Food, Meal, Item, Exercise, Workout, Movement, Set, Entry
from nutrition import nutrients
from fitness import estimate_activity_calories

router = APIRouter()


class FoodLine(BaseModel):
    name: str = Field(min_length=1, max_length=110)
    grams: float = Field(ge=1, le=5000)
    food_id: int | None = None


class Lift(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    kg: float = Field(ge=0, le=600)
    reps: int = Field(ge=1, le=500)
    seconds: int = Field(ge=0, le=86400)


class Day(BaseModel):
    model_config = ConfigDict(extra="forbid")
    steps: int = Field(ge=0, le=150000)
    water: int = Field(ge=0, le=30000)
    weight: float | None = Field(None, ge=1, le=700)
    meals: list[FoodLine] = Field(max_length=100)
    sets: list[Lift] = Field(max_length=500)


class Journal(BaseModel):
    model_config = ConfigDict(extra="forbid")
    days: dict[date, Day] = Field(min_length=1, max_length=3660)
    goal: int = Field(ge=100, le=50000)


@router.post("/journal/import")
def restore(x: Journal, preview: bool = True, db=Depends(database), u=Depends(current)):
    check(
        sum(len(d.meals) + len(d.sets) for d in x.days.values()) <= 12000,
        "Split this journal into smaller files.",
        422,
    )
    # Lock before reading existing rows so concurrent imports cannot duplicate them.
    db.execute(select(User.id).where(User.id == u.id).with_for_update())
    p = profile(db, u)
    check(p.targets, "Complete your profile first.", 422)
    check(
        max(x.days) <= today(db, u),
        "Check your time zone. This file contains future entries.",
        422,
    )
    occupied = {
        (e.day, e.kind)
        for e in owned(db, u, Entry)
        .filter(Entry.day.in_(x.days.keys()))
        .with_for_update()
    }
    for model, kind in [(Meal, "meals"), (Workout, "sets")]:
        occupied.update(
            (d, kind)
            for (d,) in db.query(model.day)
            .filter(model.user_id == u.id, model.day.in_(x.days.keys()))
            .with_for_update()
        )
    foods = defaultdict(list)
    for f in db.query(Food):
        foods[f.name.rsplit(" #", 1)[0]].append(f)
    exercises = {m.name: m.id for m in db.query(Exercise)}
    added = defaultdict(int)
    skipped = defaultdict(int)
    for day, row in sorted(x.days.items()):
        for kind in ["steps", "weight", "water", "meals", "sets"]:
            value = getattr(row, kind)
            if not value:
                continue
            count = len(value) if isinstance(value, list) else 1
            if (day, kind) in occupied:
                skipped[kind] += count
                continue
            added[kind] += count
            if kind == "meals":
                for portion in row.meals:
                    options = foods[portion.name.rsplit(" #", 1)[0]]
                    if portion.food_id:
                        options = [f for f in options if f.id == portion.food_id]
                    check(
                        len(options) == 1,
                        f"Cannot uniquely match {portion.name} on {day}. No entries imported.",
                        422,
                    )
                    if preview:
                        continue
                    food = options[0]
                    meal = Meal(user_id=u.id, day=day, name="Device journal")
                    db.add(meal)
                    db.flush()
                    db.add(
                        Item(
                            meal_id=meal.id,
                            food_id=food.id,
                            grams=portion.grams,
                            nutrients=nutrients(food, portion.grams),
                        )
                    )
            elif kind == "sets":
                check(
                    all(s.name in exercises for s in row.sets),
                    f"Unknown exercise on {day}. No entries imported.",
                    422,
                )
                seconds = sum(s.seconds for s in row.sets)
                check(seconds <= 86400, "Workout duration exceeds a day.", 422)
                if preview:
                    continue
                ids = list(dict.fromkeys(exercises[s.name] for s in row.sets))
                w = Workout(
                    user_id=u.id,
                    day=day,
                    name="Device journal",
                    routine=ids,
                    done=True,
                    seconds=seconds,
                    kcal=estimate_activity_calories(p.details["weight"], seconds / 60),
                )
                db.add(w)
                db.flush()
                moves = {i: Movement(workout_id=w.id, exercise_id=i) for i in ids}
                db.add_all(moves.values())
                db.flush()
                db.add_all(
                    Set(movement_id=moves[exercises[s.name]].id, reps=s.reps, kg=s.kg)
                    for s in row.sets
                )
            elif not preview:
                db.add(
                    Entry(
                        user_id=u.id,
                        kind=kind,
                        day=day,
                        amount=value,
                        details={"source": "journal"},
                        event_key=f"journal:{kind}:{day}",
                    )
                )
    if not preview:
        db.commit()
    return dict(preview=preview, added=added, skipped=skipped)


@router.get("/progress/weekly")
def weekly(db=Depends(database), u=Depends(current)):
    end = today(db, u)
    history = daily(db, u, 14)
    target = profile(db, u).targets.get("steps", 8000)

    def period(last):
        first = last - timedelta(days=6)
        rows = [r for r in history if first <= r["day"] <= last]
        totals = {
            k: round(sum(float(r[k]) for r in rows), 1)
            for k in ("steps", "water", "workouts", "seconds", "kcal", "protein")
        }
        return dict(
            start=first,
            end=last,
            days=len(rows),
            goals=sum(r["steps"] >= target for r in rows),
            **totals,
        )

    return dict(
        current=period(end), previous=period(end - timedelta(days=7)), target=target
    )


class Preference(BaseModel):
    enabled: bool


@router.post("/preferences/weekly")
def weekly_preference(x: Preference, db=Depends(database), u=Depends(current)):
    from db import env
    from core import records, save

    check(
        not x.enabled
        or (env("PULSE_RENDER_FREE") != "1" and u.verified and mail_configured() and not u.email.endswith("@guest.invalid")),
        "Weekly email requires a verified address and configured mail service.",
        409,
    )
    db.execute(select(User.id).where(User.id == u.id).with_for_update())
    row = records(db, u, "weekly-email").with_for_update().first()
    if not row:
        row = save(db, u, "weekly-email", {})
    row.data = {**row.data, "enabled": x.enabled}
    db.commit()
    return {"enabled": x.enabled}


@router.get("/preferences/weekly")
def get_weekly(db=Depends(database), u=Depends(current)):
    from db import env
    from core import records

    row = records(db, u, "weekly-email").first()
    return dict(
        scheduled=env("PULSE_RENDER_FREE") != "1",
        available=bool(
            env("PULSE_RENDER_FREE") != "1" and u.verified and mail_configured() and not u.email.endswith("@guest.invalid")
        ),
        enabled=bool(row and row.data.get("enabled")),
    )
