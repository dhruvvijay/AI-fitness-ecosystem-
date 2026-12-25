import csv
import io
import urllib.request
import zipfile

from db import Exercise, Food, Session

source = "https://fdc.nal.usda.gov/fdc-datasets/FoodData_Central_sr_legacy_food_csv_2018-04.zip"
keys = {
    1008: "kcal",
    1003: "protein",
    1004: "fat",
    1005: "carbs",
    1079: "fiber",
    2000: "sugar",
    1087: "calcium mg",
    1089: "iron mg",
    1090: "magnesium mg",
    1091: "phosphorus mg",
    1092: "potassium mg",
    1093: "sodium mg",
    1095: "zinc mg",
    1106: "vitamin A µg",
    1109: "vitamin E mg",
    1114: "vitamin D µg",
    1162: "vitamin C mg",
    1165: "B1 mg",
    1166: "B2 mg",
    1167: "B3 mg",
    1175: "B6 mg",
    1177: "folate µg",
    1178: "B12 µg",
    1185: "vitamin K µg",
    1258: "saturated fat",
    1253: "cholesterol mg",
}


def foods(path=None):
    import gzip, json
    from pathlib import Path

    bundled = Path(__file__).with_name("usda.json.gz")
    if path is None and bundled.is_file():
        with gzip.open(bundled, "rt") as f:
            for i, name, nutrients in json.load(f):
                yield Food(id=i, name=name, nutrients=nutrients)
        return
    z = zipfile.ZipFile(
        path or io.BytesIO(urllib.request.urlopen(source, timeout=90).read())
    )

    def rows(name):
        return csv.DictReader(
            io.TextIOWrapper(
                z.open(z.namelist()[0] + name + ".csv"), encoding="utf-8-sig"
            )
        )

    values = {}
    for r in rows("food_nutrient"):
        k = keys.get(int(r["nutrient_id"]))
        if k and r["amount"]:
            values.setdefault(r["fdc_id"], {})[k] = float(r["amount"])
    for r in rows("food"):
        i = r["fdc_id"]
        n = values.get(i, {})
        if "kcal" in n:
            yield Food(
                id=int(i),
                name=r["description"].split(" (Includes foods")[0][:87] + " #" + i,
                nutrients=n,
            )


moves = [
    (
        "Chair squat",
        "Legs",
        "Home",
        "Sit your hips back toward a stable chair, then stand through your whole foot.",
    ),
    (
        "Wall push-up",
        "Chest",
        "Home",
        "Brace your trunk. Bend elbows toward the wall and press away.",
    ),
    (
        "Glute bridge",
        "Glutes",
        "Home",
        "Lie on your back, knees bent. Lift your hips without arching.",
    ),
    (
        "Bird dog",
        "Core",
        "Home",
        "From hands and knees extend opposite limbs. Keep hips level.",
    ),
    (
        "Calf raise",
        "Legs",
        "Home",
        "Hold a stable support. Rise onto toes and lower slowly.",
    ),
    (
        "Standing march",
        "Cardio",
        "Home",
        "Lift alternating knees at a comfortable cadence.",
    ),
    (
        "Dead bug",
        "Core",
        "Home",
        "Lie on your back. Lower opposite limbs, keeping your back steady.",
    ),
    (
        "Reverse lunge",
        "Legs",
        "Home",
        "Step back and bend both knees within a comfortable range.",
    ),
    (
        "Seated cable row",
        "Back",
        "Gym",
        "Draw handles to ribs, keeping shoulders down. Return slowly.",
    ),
    (
        "Dumbbell press",
        "Chest",
        "Gym",
        "Lie on a bench. Press light weights up, then lower under control.",
    ),
    (
        "Leg press",
        "Legs",
        "Gym",
        "Keep hips on the pad and press without locking knees.",
    ),
    (
        "Lat pulldown",
        "Back",
        "Gym",
        "Pull the bar toward upper chest without swinging.",
    ),
    ("Dumbbell curl", "Arms", "Gym", "Keep elbows close and curl up without swinging."),
    (
        "Cable triceps pressdown",
        "Arms",
        "Gym",
        "Keep upper arms still and extend elbows slowly.",
    ),
]
if __name__ == "__main__":
    import sys

    with Session.begin() as db:
        if not db.query(Food).first():
            db.add_all(list(foods(sys.argv[1] if len(sys.argv) > 1 else None)))
        if not db.query(Exercise).first():
            for n, m, l, t in moves:
                db.add(
                    Exercise(name=n, details=dict(muscle=m, location=l, instructions=t))
                )
