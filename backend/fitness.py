from datetime import date
from typing import Literal
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from fastapi import HTTPException
from pydantic import BaseModel, ConfigDict, Field, field_validator

factors = {
    "Sedentary": 1.2,
    "Lightly active": 1.375,
    "Moderately active": 1.55,
    "Very active": 1.725,
    "Highly active": 1.9,
}


class Assessment(BaseModel):
    model_config = ConfigDict(str_max_length=240, allow_inf_nan=False)
    birth: date
    height: float = Field(ge=120, le=230)
    weight: float = Field(ge=35, le=300)
    sex: Literal["Female", "Male"]
    activity: str
    goal: Literal[
        "Maintain weight",
        "Lose weight",
        "Gain weight",
        "Gain muscle",
        "Improve endurance",
        "General fitness",
        "Increase activity",
    ]
    diet: str = "No restrictions"
    allergies: str = ""
    avoid: str = ""
    cuisine: str = ""
    budget: str = ""
    meals: int = Field(4, ge=3, le=5)
    location: Literal["Home", "Gym"] = "Home"
    level: str = "Beginner"
    equipment: str = ""
    preferred: str = ""
    limitations: str = ""
    days: int = Field(3, ge=1, le=7)
    minutes: int = Field(30, ge=10, le=120)
    steps: int = Field(8000, ge=100, le=50000)
    zone: str = "UTC"

    @field_validator("zone")
    @classmethod
    def valid_zone(cls, v):
        try:
            ZoneInfo(v)
        except (ZoneInfoNotFoundError, ValueError):
            raise ValueError("Invalid timezone")
        return v


def calculate_bmi(weight, height):
    return round(weight / (height / 100) ** 2, 1)


def calculate_bmr(weight, height, age, sex):
    return round(10 * weight + 6.25 * height - 5 * age + (5 if sex == "Male" else -161))


def calculate_tdee(bmr, activity):
    return round(bmr * factors[activity])


def calculate_maintenance_calories(bmr, activity):
    return calculate_tdee(bmr, activity)


def calculate_target_calories(maintenance, goal, bmi, bmr):
    if goal == "Lose weight" and bmi >= 20:
        return max(1500, bmr, maintenance - min(300, round(maintenance * 0.1)))
    if goal in ["Gain muscle", "Gain weight"]:
        return maintenance + min(250, round(maintenance * 0.1))
    return maintenance


def calculate_calorie_balance(consumed, target, maintenance):
    return dict(
        remaining=round(target - consumed), balance=round(consumed - maintenance)
    )


def calculate_macro_targets(kcal):
    return dict(
        protein=round(0.25 * kcal / 4),
        carbs=round(0.45 * kcal / 4),
        fat=round(0.3 * kcal / 9),
    )


def calculate_goal_progress(value, target):
    return min(100, round(100 * value / target, 1))


def estimate_activity_calories(weight, minutes, met=4):
    return round((met - 1) * 3.5 * weight * minutes / 200)


def calculate(p):
    d = date.today()
    age = d.year - p.birth.year - ((d.month, d.day) < (p.birth.month, p.birth.day))
    if not 18 <= age <= 100 or p.activity not in factors:
        raise HTTPException(
            422,
            "Choose a valid activity level. These estimates are for adults aged 18–100 only.",
        )
    bmi = calculate_bmi(p.weight, p.height)
    bmr = calculate_bmr(p.weight, p.height, age, p.sex)
    maintenance = calculate_maintenance_calories(bmr, p.activity)
    kcal = calculate_target_calories(maintenance, p.goal, bmi, bmr)
    if not 15 <= bmi <= 50 or not 1500 <= kcal <= 5000:
        raise HTTPException(
            422,
            "Outside the supported estimation range. Consult a registered dietitian for personal targets.",
        )
    return dict(
        bmi=bmi,
        bmr=bmr,
        maintenance=maintenance,
        factor=factors[p.activity],
        kcal=kcal,
        steps=p.steps,
        water=round(min(3500, max(1800, p.weight * 30))),
        **calculate_macro_targets(kcal),
    )
