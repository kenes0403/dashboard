"""Import every model module here so Alembic autogenerate sees the full metadata."""

from app.auth.models import HouseholdMember, User
from app.db import Base
from app.modules.applications.models import Application
from app.modules.calendar.models import AvailabilityPrefs, CalendarEvent, Routine
from app.modules.dashboard.models import (
    Board,
    BoardColumn,
    Habit,
    HabitCheck,
    Metric,
    MetricEntry,
    QuickTodo,
    Sprint,
    SprintPrefs,
    Task,
)
from app.modules.education.models import (
    Certification,
    CertPath,
    CertStep,
    LearningLog,
    LearningResource,
)
from app.modules.finance.models import Expense, FxRate, Subscription
from app.modules.google.models import GoogleAccount
from app.modules.interviews.models import CandidateProfile, InterviewProcess, InterviewRound
from app.modules.mcp.models import ApiToken
from app.modules.prep.models import PrepProgress
from app.modules.push.models import AppSecret, PushPrefs, PushSent, PushSubscription, Reminder
from app.modules.shopping.models import ShoppingItem, ShoppingStore

__all__ = [
    "Application",
    "ApiToken",
    "HouseholdMember",
    "ShoppingItem",
    "ShoppingStore",
    "AppSecret",
    "AvailabilityPrefs",
    "Reminder",
    "Routine",
    "Base",
    "CalendarEvent",
    "CandidateProfile",
    "Expense",
    "FxRate",
    "Sprint",
    "SprintPrefs",
    "Subscription",
    "InterviewProcess",
    "InterviewRound",
    "CertPath",
    "CertStep",
    "Certification",
    "LearningLog",
    "LearningResource",
    "GoogleAccount",
    "PrepProgress",
    "PushPrefs",
    "QuickTodo",
    "PushSent",
    "PushSubscription",
    "Board",
    "BoardColumn",
    "Habit",
    "HabitCheck",
    "Metric",
    "MetricEntry",
    "Task",
    "User",
]
