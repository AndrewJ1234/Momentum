from urllib.parse import urlparse
import httpx
import os

PRODUCTIVE = {
    "github.com", "stackoverflow.com", "docs.python.org",
    "developer.mozilla.org", "notion.so", "linear.app",
    "figma.com", "claude.ai", "chat.openai.com"
}

UNPRODUCTIVE = {
    "twitter.com", "x.com", "instagram.com", "tiktok.com",
    "facebook.com", "reddit.com", "netflix.com", "youtube.com"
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

async def ollama_classify(url: str, title: str) -> str:
    prompt = (
        f"Classify this browser tab as exactly one of: productive, neutral, unproductive.\n"
        f"URL: {url}\n"
        f"Title: {title}\n"
        f"Reply with exactly one word."
    )
    try:
        async with httpx.AsyncClient(timeout=10) as client:
            response = await client.post(
                f"{os.getenv('OLLAMA_URL')}/api/generate",
                json={"model": "llama3", "prompt": prompt, "stream": False}
            )
            result = response.json()["response"].strip().lower()
            if result in SCORE_MAP:
                return result
            return "neutral"
    except:
        return "neutral"

async def classify(url: str, title: str, db_label: str | None) -> tuple[str, int]:
    if db_label:
        return db_label, SCORE_MAP[db_label]

    domain = extract_domain(url)
    label = hardcoded_classify(domain)

    if not label:
        label = await ollama_classify(url, title)

    return label, SCORE_MAP[label]