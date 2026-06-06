from fastapi import FastAPI
from routes import goals, peak_hours, top_domains
from routes import tracker, sessions, scores
from fastapi.middleware.cors import CORSMiddleware
# from routes.top_domains import router as top_domains

app = FastAPI()

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:3000"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(sessions.router)
app.include_router(scores.router)
app.include_router(tracker.router)
app.include_router(top_domains.router)
app.include_router(peak_hours.router)  # peak_hours router
app.include_router(goals.router)       # goals router
    