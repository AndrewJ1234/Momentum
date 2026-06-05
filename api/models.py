from sqlalchemy import Column, String, Integer, Float, DateTime, Text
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