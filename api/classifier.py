from urllib.parse import urlparse
from dotenv import load_dotenv
from fastapi import APIRouter, Depends, Query
import httpx
import json
import os
import re

load_dotenv()

PRODUCTIVE = {
    # Dev reference & tools
    "github.com", "gitlab.com", "bitbucket.org",
    "stackoverflow.com", "stackexchange.com",
    "docs.python.org", "developer.mozilla.org", "web.dev", "devdocs.io",
    "replit.com", "codepen.io", "jsfiddle.net", "codesandbox.io",
    "docs.github.com", "docs.gitlab.com",
    # Learning
    "leetcode.com", "hackerrank.com", "exercism.org", "codewars.com", "neetcode.io",
    "coursera.org", "udemy.com", "edx.org", "khanacademy.org", "brilliant.org",
    "css-tricks.com", "dev.to", "medium.com",
    "freecodecamp.org", "theodinproject.com", "roadmap.sh",
    "docs.rs", "crates.io", "npmjs.com", "pypi.org",
    # Databases, frameworks, language docs
    "postgresql.org", "mysql.com", "redis.io", "mongodb.com",
    "react.dev", "vuejs.org", "angular.io", "svelte.dev", "nextjs.org",
    "fastapi.tiangolo.com", "flask.palletsprojects.com", "djangoproject.com",
    "rust-lang.org", "go.dev", "kotlinlang.org", "swift.org",
    # Work tools
    "notion.so", "app.notion.com", "linear.app",
    "slack.com", "teams.microsoft.com", "zoom.us",
    "canva.com", "drive.google.com", "docs.google.com", "sheets.google.com",
    "figma.com", "miro.com",
    # AI / research
    "claude.ai", "chatgpt.com", "openai.com", "perplexity.ai",
    "arxiv.org", "scholar.google.com", "semanticscholar.org",
    "britannica.com",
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
    # Google utilities
    "google.com", "gmail.com", "calendar.google.com", "maps.google.com",
    # Reference
    "wikipedia.org",
    # News (leisure reading, not distraction-grade)
    "bbc.com", "bbc.co.uk", "nytimes.com", "theguardian.com",
    "reuters.com", "apnews.com", "npr.org", "cnn.com", "nbcnews.com",
    "washingtonpost.com", "wsj.com", "bloomberg.com", "economist.com",
    "techcrunch.com", "theverge.com", "arstechnica.com", "wired.com",
    "hackernews.com", "news.ycombinator.com",
    "weather.com", "google.com/maps",
}

# Keywords matched against the full URL + window title (case-insensitive).
# Checked before Ollama so these are always caught regardless of domain.
UNPRODUCTIVE_URL_KEYWORDS = [
    "anime",
]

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
    # Exact match
    if domain in PRODUCTIVE:   return "productive"
    if domain in UNPRODUCTIVE: return "unproductive"
    if domain in NEUTRAL:      return "neutral"
    # Subdomain fallback: play.hulu.com → hulu.com
    parts = domain.split(".")
    if len(parts) > 2:
        parent = ".".join(parts[-2:])
        if parent in PRODUCTIVE:   return "productive"
        if parent in UNPRODUCTIVE: return "unproductive"
        if parent in NEUTRAL:      return "neutral"
    return None

async def ollama_classify_app(app_name: str, window_title: str = "") -> str:
    """Use Ollama to classify a desktop app not covered by hardcoded rules."""
    prompt = (
        f"Classify this macOS desktop application as exactly one of: productive, neutral, unproductive.\n"
        f"App: {app_name}\n"
        f"Window title: {window_title}\n"
        f"productive = coding tools, terminals, IDEs, office/writing apps, design tools, video editing, work communication\n"
        f"unproductive = games, video streaming clients, social media native apps, music players during distraction\n"
        f"neutral = system utilities, file manager, settings, calendar, notes, preview, app store\n"
        f"Reply with exactly one word: productive, neutral, or unproductive."
    )
    try:
        async with httpx.AsyncClient(timeout=10) as client:
            response = await client.post(
                f"{os.getenv('OLLAMA_URL')}/api/generate",
                json={"model": "qwen2.5:1.5b", "prompt": prompt, "stream": False, "think": False}
            )
            result = response.json()["response"].strip().lower()
            if result in SCORE_MAP:
                return result
            return "neutral"
    except Exception:
        return "neutral"


async def ollama_classify(url: str, title: str, page_context: str = "") -> str:
    prompt = (
        f"Classify this browser tab as exactly one of: productive, neutral, unproductive.\n"
        f"URL: {url}\n"
        f"Title: {title}\n"
        f"Page content: {page_context}\n"
        f"productive = coding, learning, documentation, work tools, reading educational or technical content\n"
        f"unproductive = entertainment streaming, social media, games, short-form video, meme browsing\n"
        f"neutral = news, email, maps, search results, system pages, casual leisure reading\n"
        f"Reply with exactly one word: productive, neutral, or unproductive."
    )
    try:
        async with httpx.AsyncClient(timeout=10) as client:
            response = await client.post(
                f"{os.getenv('OLLAMA_URL')}/api/generate",
                json={"model": "qwen2.5:1.5b", "prompt": prompt, "stream": False, "think": False}
            )
            result = response.json()["response"].strip().lower()
            if result in SCORE_MAP:
                return result
            return "neutral"
    except Exception:
        return "neutral"

async def classify(url: str, title: str, page_context: str = "", db_label: str | None = None) -> tuple[str, int]:
    # Hardcoded rules always win — they're explicit and up-to-date.
    # DB cache is checked second (covers Ollama-classified domains).
    domain = extract_domain(url)
    label = hardcoded_classify(domain)
    if label:
        return label, SCORE_MAP[label]

    # Keyword rules: catch entertainment sites regardless of domain
    haystack = (url + " " + title).lower()
    if any(kw in haystack for kw in UNPRODUCTIVE_URL_KEYWORDS):
        return "unproductive", SCORE_MAP["unproductive"]

    if db_label:
        return db_label, SCORE_MAP[db_label]

    label = await ollama_classify(url, title, page_context or "")
    return label, SCORE_MAP[label]

def _parse_json_response(raw: str) -> dict | None:
    """Extract the first JSON object from a model response, stripping markdown fences."""
    raw = re.sub(r"<think>.*?</think>", "", raw, flags=re.DOTALL).strip()
    # Strip ```json ... ``` fences
    m = re.search(r"```(?:json)?\s*([\s\S]+?)```", raw)
    if m:
        raw = m.group(1).strip()
    # Find first {...} block
    m = re.search(r"\{[\s\S]+\}", raw)
    if not m:
        return None
    try:
        return json.loads(m.group(0))
    except json.JSONDecodeError:
        return None

def _to_domain(raw: str) -> str:
    """Strip a URL or hostname down to bare domain (no path, no www)."""
    try:
        from urllib.parse import urlparse
        host = urlparse(raw if raw.startswith("http") else f"https://{raw}").hostname or raw
        return host.removeprefix("www.")
    except Exception:
        return raw.split("/")[0]


async def generate_insight(stats: dict) -> dict:
    top_prod   = ", ".join(_to_domain(s) for s in stats.get("top_productive",   [])[:3]) or "none"
    top_unprod = ", ".join(_to_domain(s) for s in stats.get("top_unproductive", [])[:3]) or "none"
    prod_pct   = round(stats["productive"] / stats["total_events"] * 100) if stats["total_events"] else 0

    has_prod   = top_prod   != "none"
    has_unprod = top_unprod != "none"

    # Tie each field to real data. With no unproductive events, the model must not
    # invent a distraction (it tends to reach for "Instagram"/"social media").
    working_rule = (f"- working: what is going well; name {top_prod}" if has_prod
                    else '- working: set to "" (no productive activity logged)')
    habit_rule   = (f"- habit: the biggest distraction to cut; name ONLY one of: {top_unprod}" if has_unprod
                    else '- habit: set to "" (there were NO unproductive events — do not name any app)')

    prompt = (
        "You are a productivity coach. Reply ONLY with a valid JSON object — no markdown, no explanation.\n"
        "Schema: {\"working\": \"str\", \"habit\": \"str\", \"tip\": \"str\"}\n\n"
        f"Period: {stats['period']}\n"
        f"Productive events: {stats['productive']} ({prod_pct}%)\n"
        f"Unproductive events: {stats['unproductive']}\n"
        f"Score: {stats.get('productivity_pct', prod_pct)}%\n"
        f"Top productive: {top_prod}\n"
        f"Top unproductive: {top_unprod}\n\n"
        "Rules — each value must be ONE short sentence, 15 words max, no URLs:\n"
        f"{working_rule}\n"
        f"{habit_rule}\n"
        "- tip: one concrete, general action to take today\n"
        "CRITICAL: only mention apps or sites named in the data above. Never invent app or site names.\n"
        "Output the JSON now:"
    )
    try:
        async with httpx.AsyncClient(timeout=30) as client:
            response = await client.post(
                f"{os.getenv('OLLAMA_URL')}/api/generate",
                json={"model": "qwen2.5:1.5b", "prompt": prompt, "stream": False, "think": False}
            )
            raw = response.json()["response"].strip()
            parsed = _parse_json_response(raw)
            if parsed and all(k in parsed for k in ("working", "habit", "tip")):
                # Guardrail: never surface a fabricated field when there's no data behind it.
                if not has_unprod: parsed["habit"]   = None
                if not has_prod:   parsed["working"] = None
                return parsed
            # Fallback: treat whole response as a tip
            return {"working": None, "habit": None, "tip": raw[:300] if raw else None}
    except Exception as e:
        return {"working": None, "habit": None, "tip": None, "error": str(e)}