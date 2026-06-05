from fastapi import FastAPI
from routes import tracker
from routes import scores
from routes import sessions

app = FastAPI()

app.include_router(sessions.router)
app.include_router(scores.router)
app.include_router(tracker.router)