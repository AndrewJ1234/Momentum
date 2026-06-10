from urllib.parse import urlparse
from dotenv import load_dotenv
from fastapi import APIRouter, Depends, Query
import httpx
import os

load_dotenv()

PRODUCTIVE = {
    "github.com", "stackoverflow.com", "docs.python.org",
    "developer.mozilla.org", "notion.so", "linear.app", "slack.com", "teams.microsoft.com", "zoom.us",
    "app.notion.com", "canva.com", "drive.google.com", "docs.google.com", "sheets.google.com",

}

UNPRODUCTIVE = {
    # Social media
    "twitter.com", "x.com", "instagram.com", "tiktok.com",
    "facebook.com", "reddit.com", "youtube.com", "twitch.tv",
    "snapchat.com", "pinterest.com", "tumblr.com", "threads.net",
    # Streaming
    "netflix.com", "hulu.com", "disneyplus.com", "primevideo.com",
    "hbomax.com", "max.com", "peacocktv.com", "paramountplus.com",
    "appletv.com", "tv.apple.com", "crunchyroll.com", "funimation.com",
    "espn.com", "espnplus.com", "sling.com", "fubo.tv", "discoveryplus.com",
}

NEUTRAL = {
    "google.com", "wikipedia.org", "gmail.com",
    "calendar.google.com", "maps.google.com"
}

SCORE_MAP = {
    "productive": 1,
    "neutral": 0,
    "unproductive": -1
}

def extract_domain(url: str) -> str:
    try:
        return urlparse(url).netloc.replace("www.", "")
    except:
        return ""

def hardcoded_classify(domain: str) -> str | None:
    if domain in PRODUCTIVE:
        return "productive"
    if domain in UNPRODUCTIVE:
        return "unproductive"
    if domain in NEUTRAL:
        return "neutral"
    return None

async def ollama_classify(url: str, title: str, page_context: str = "") -> str:
    prompt = (
        f"Classify this browser tab as exactly one of: productive, neutral, unproductive.\n"
        f"URL: {url}\n"
        f"Title: {title}\n"
        f"Page content: {page_context}\n"
        f"Reply with exactly one word."
    )
    try:
        async with httpx.AsyncClient(timeout=10) as client:
            response = await client.post(
                f"{os.getenv('OLLAMA_URL')}/api/generate",
                json={"model": "qwen3.5", "prompt": prompt, "stream": False, "think": False}
            )
            result = response.json()["response"].strip().lower()
            if result in SCORE_MAP:
                return result
            return "neutral"
    except:
        return "neutral"

async def classify(url: str, title: str, page_context: str = "", db_label: str | None = None) -> tuple[str, int]:
    if db_label:
        return db_label, SCORE_MAP[db_label]

    domain = extract_domain(url)
    label = hardcoded_classify(domain)

    if not label:
        label = await ollama_classify(url, title, page_context  or "")

    return label, SCORE_MAP[label]

async def generate_insight(stats: dict) -> str:
    prompt = (
        f"You are a productivity coach. Based on this data, give a short 2-3 sentence "
        f"insight and one actionable tip. Be direct and specific.\n\n"
        f"Period: {stats['period']}\n"
        f"Total events: {stats['total_events']}\n"
        f"Productive: {stats['productive']}\n"
        f"Unproductive: {stats['unproductive']}\n"
        f"Neutral: {stats['neutral']}\n"
        f"Total score: {stats['total_score']}\n"
        f"Top productive domains: {', '.join(stats.get('top_productive', []))}\n"
        f"Top unproductive domains: {', '.join(stats.get('top_unproductive', []))}\n"
    )
    try:
        async with httpx.AsyncClient(timeout=30) as client:
            response = await client.post(
                f"{os.getenv('OLLAMA_URL')}/api/generate",
                json={"model": "qwen3.5", "prompt": prompt, "stream": False, "think": False}
            )
            return response.json()["response"].strip()
    except Exception as e:
        return f"Unable to generate insight: {str(e)}"