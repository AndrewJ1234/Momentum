from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session
from pydantic import BaseModel
from datetime import datetime
from typing import Optional
from database import get_db
from models import Event, DomainLabel
from classifier import classify, extract_domain, hardcoded_classify
from auth import verify_token

router = APIRouter()

class TabEvent(BaseModel):
    url: str
    title: Optional[str] = None
    timestamp: str
    page_context: Optional[str] = None

class BatchPayload(BaseModel):
    events: list[TabEvent]

@router.post("/sessions/batch")
async def ingest_batch(payload: BatchPayload, db: Session = Depends(get_db), _=Depends(verify_token)):
    saved = 0

    for event in payload.events:
        domain = extract_domain(event.url)

        # check domain cache
        cached = db.query(DomainLabel).filter(DomainLabel.domain == domain).first()
        cached_label = cached.label if cached else None

        # classify
        label, score = await classify(event.url, event.title or "", event.pageContext or "", cached_label)

        # write to domain cache if it was a fresh classification
        if not cached and domain:
            hardcoded_result = hardcoded_classify(domain)
            db.add(DomainLabel(
                domain=domain,
                label=label,
                source="hardcoded" if hardcoded_result else "ollama"
            ))

        # write event
        db.add(Event(
            url=event.url,
            title=event.title,
            timestamp=datetime.fromisoformat(event.timestamp),
            source="extension",
            label=label,
            score=score
        ))

        saved += 1

    db.commit()
    return { "saved": saved }