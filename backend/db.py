import os
from datetime import datetime, timezone
from pathlib import Path

from dotenv import load_dotenv
from sqlalchemy import (
    JSON,
    Boolean,
    Column,
    Date,
    DateTime,
    ForeignKey,
    Integer,
    Numeric,
    String,
    UniqueConstraint,
    create_engine,
)
from sqlalchemy.orm import declarative_base, sessionmaker

load_dotenv(Path(__file__).resolve().parents[1] / ".env")
env = os.getenv
url = (
    env("DATABASE_URL")
    or f"mysql+pymysql://pulse:{env('MYSQL_PASSWORD')}@{env('DB_HOST', '127.0.0.1')}/pulse?charset=utf8mb4"
)
options = {}
if env("PULSE_RENDER_FREE") == "1":
    options = dict(pool_size=3, max_overflow=1, pool_recycle=240,
                   connect_args={"connect_timeout": 12})
engine = create_engine(url, pool_pre_ping=True, **options)
Session = sessionmaker(engine, expire_on_commit=False)


def database():
    with Session() as db:
        yield db


def now():
    return datetime.now(timezone.utc).replace(tzinfo=None)


Base = declarative_base()


class Row(Base):
    __abstract__ = True
    id = Column(Integer, primary_key=True)
    created = Column(DateTime, default=now, nullable=False)
    updated = Column(DateTime, default=now, onupdate=now, nullable=False)


class User(Row):
    __tablename__ = "users"
    email = Column(String(254), unique=True, nullable=False)
    first = Column(String(60), nullable=False)
    last = Column(String(60), nullable=False)
    phone = Column(String(32))
    password = Column(String(255))
    google = Column(String(255), unique=True)
    verified = Column(Boolean, default=False)
    active = Column(Boolean, default=True)
    role = Column(String(12), default="USER")


def ref(table):
    return Column(
        Integer,
        ForeignKey(table + ".id", ondelete="CASCADE"),
        index=True,
        nullable=False,
    )


class Owned(Row):
    __abstract__ = True
    user_id = ref("users")


class Profile(Owned):
    __tablename__ = "user_profiles"
    __table_args__ = (UniqueConstraint("user_id"),)
    details = Column(JSON, default=dict)
    targets = Column(JSON, default=dict)


class Token(Owned):
    __tablename__ = "user_sessions"
    kind = Column(String(20))
    digest = Column(String(64), unique=True)
    expires = Column(DateTime, nullable=False)
    agent = Column(String(200))


class Entry(Owned):
    __tablename__ = "activity_events"
    __table_args__ = (UniqueConstraint("user_id", "event_key"),)
    event_key = Column(String(80))
    day = Column(Date, index=True, nullable=False)
    kind = Column(String(24), index=True, nullable=False)
    amount = Column(Numeric(10, 2), nullable=False)
    details = Column(JSON, default=dict)


class Food(Row):
    __tablename__ = "foods"
    name = Column(String(100), unique=True, nullable=False)
    nutrients = Column(JSON, nullable=False)


class Meal(Owned):
    __tablename__ = "meals"
    day = Column(Date, index=True, nullable=False)
    name = Column(String(60))


class Item(Row):
    __tablename__ = "meal_items"
    meal_id = ref("meals")
    food_id = Column(Integer, ForeignKey("foods.id"), nullable=False)
    grams = Column(Numeric(8, 2), nullable=False)
    nutrients = Column(JSON)


class Exercise(Row):
    __tablename__ = "exercises"
    name = Column(String(80), unique=True)
    details = Column(JSON)


class Workout(Owned):
    __tablename__ = "workout_sessions"
    day = Column(Date, index=True)
    name = Column(String(80))
    seconds = Column(Integer, default=0)
    kcal = Column(Integer, default=0)
    done = Column(Boolean, default=False)
    routine = Column(JSON)


class Movement(Row):
    __tablename__ = "workout_session_exercises"
    workout_id = ref("workout_sessions")
    exercise_id = Column(Integer, ForeignKey("exercises.id"), nullable=False)


class Set(Row):
    __tablename__ = "workout_sets"
    movement_id = ref("workout_session_exercises")
    reps = Column(Integer)
    kg = Column(Numeric(6, 2))


class Record(Owned):
    __tablename__ = "user_records"
    kind = Column(String(32), index=True, nullable=False)
    data = Column(JSON, nullable=False)


class Integration(Owned):
    __tablename__ = "integration_accounts"
    provider = Column(String(30))
    cipher = Column(String(8000))
    __table_args__ = (UniqueConstraint("user_id", "provider"),)
