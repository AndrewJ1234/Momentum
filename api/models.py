from sqlalchemy import Column, String, Integer, Float, DateTime, Text, Boolean, Date, func
from sqlalchemy.dialects.postgresql import UUID
from database import Base
import uuid
from datetime import datetime

class Event(Base):
    __tablename__ = "events"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    url = Column(String, nullable=True)
    title = Column(String, nullable=True)
    app_name = Column(String, nullable=True)
    duration_seconds = Column(Float, nullable=True)  # seconds spent in this app/tab
    timestamp = Column(DateTime, nullable=False)
    source = Column(String, nullable=False)  # "extension" or "tracker"
    label = Column(String, nullable=True)    # "productive", "neutral", "unproductive"
    score = Column(Integer, nullable=True)   # +1, 0, -1
    created_at = Column(DateTime, default=datetime.utcnow)

class DomainLabel(Base):
    __tablename__ = "domain_labels"

    domain = Column(String, primary_key=True)
    label = Column(String, nullable=False)   # "productive", "neutral", "unproductive"
    source = Column(String, nullable=False)  # "hardcoded" or "ollama"
    created_at = Column(DateTime, default=datetime.utcnow)

class Score(Base):
    __tablename__ = "scores"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    period = Column(String, nullable=False)  # "hourly" or "daily"
    period_start = Column(DateTime, nullable=False)
    total_events = Column(Integer, default=0)
    productive = Column(Integer, default=0)
    unproductive = Column(Integer, default=0)
    neutral = Column(Integer, default=0)
    score = Column(Float, default=0.0)
    created_at = Column(DateTime, default=datetime.utcnow)

class Goal(Base):
    """
    A usage limit for a specific domain.
    When used_minutes >= limit_minutes the extension blocks that domain.
    """
    __tablename__ = "goals"
 
    id            = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    domain        = Column(String, nullable=False, unique=True)  # e.g. "instagram.com"
    label         = Column(String, nullable=True)                # display name
    limit_minutes = Column(Integer, nullable=False)              # daily cap
    active        = Column(Boolean, default=True, nullable=False)
    created_at    = Column(DateTime, default=datetime.utcnow)
 
 
class PeakHourRating(Base):
    """
    One row per hour per day — user's self-reported energy/focus level.
    rating: 0=exhausted, 1=low, 2=ok, 3=focused, 4=peak
    """
    __tablename__ = "peak_hour_ratings"
 
    id         = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    hour       = Column(Integer, nullable=False)   # 0-23
    rating     = Column(Integer, nullable=False)   # 0-4
    note       = Column(Text, nullable=True)
    rated_date = Column(Date, nullable=False)
    created_at = Column(DateTime, default=datetime.utcnow)
 
 
class PeakHourSettings(Base):
    """
    Single-row settings table for the peak hours feature.
    """
    __tablename__ = "peak_hour_settings"
 
    id                = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    prompting_enabled = Column(Boolean, default=True, nullable=False)