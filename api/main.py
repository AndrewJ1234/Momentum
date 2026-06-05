from fastapi import FastAPI
from routes import sessions

app = FastAPI()

app.include_router(sessions.router)