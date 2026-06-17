from fastapi import APIRouter, Depends, HTTPException, status, Response, Request
from sqlalchemy.orm import Session
from database import get_db
from models import User
from pydantic import BaseModel, field_validator
import bcrypt
from jose import JWTError, jwt
from datetime import datetime, timedelta
from dotenv import load_dotenv
import os, uuid, re
from typing import Optional

load_dotenv()

router = APIRouter(prefix="/auth", tags=["auth"])

JWT_SECRET          = os.getenv("JWT_SECRET_KEY", "change-me-in-production-please")
JWT_REFRESH_SECRET  = os.getenv("JWT_REFRESH_SECRET_KEY", "change-me-refresh-please")
ALGORITHM           = "HS256"
ACCESS_EXPIRE_MIN   = 15
REFRESH_EXPIRE_DAYS = 7
MAX_ATTEMPTS        = 5
LOCKOUT_MIN         = 15

def _hash_password(password: str) -> str:
    return bcrypt.hashpw(password.encode(), bcrypt.gensalt()).decode()

def _verify_password(password: str, hashed: str) -> bool:
    return bcrypt.checkpw(password.encode(), hashed.encode())

# Stable dummy hash — prevents timing attacks on non-existent accounts
DUMMY_HASH = _hash_password("dummy-no-match-x9!")

# CMS High Impact System password requirements
# https://security.cms.gov/learn/password-requirements
# • 8+ characters
# • All 3 character categories: uppercase, lowercase, number
# • No dictionary words / common passwords
COMMON_PASSWORDS = {
    "password", "password1", "Password1", "12345678", "123456789", "87654321",
    "qwerty123", "qwerty", "abc123", "letmein", "welcome", "welcome1",
    "admin", "admin123", "root", "toor", "monkey", "dragon", "master",
    "sunshine", "princess", "shadow", "superman", "batman", "iloveyou",
    "trustno1", "hello123", "summer", "winter", "spring", "autumn",
    "january", "february", "march", "april", "may", "june", "july",
    "august", "september", "october", "november", "december",
    "passw0rd", "p@ssword", "p@ssw0rd", "changeme", "temp1234",
}


# ── schemas ──────────────────────────────────────────────────────────────────

class SignupRequest(BaseModel):
    email: str
    password: str
    display_name: str = ""

    @field_validator("email")
    @classmethod
    def validate_email(cls, v: str) -> str:
        v = v.lower().strip()
        if not re.match(r"^[a-zA-Z0-9._%+\-]+@[a-zA-Z0-9.\-]+\.[a-zA-Z]{2,}$", v):
            raise ValueError("Invalid email address")
        return v

    @field_validator("password")
    @classmethod
    def validate_password(cls, v: str) -> str:
        # Minimum 12 characters
        if len(v) < 12:
            raise ValueError("Password must be at least 12 characters")
        # All character categories required
        if not re.search(r"[A-Z]", v):
            raise ValueError("Password must contain at least one uppercase letter (A–Z)")
        if not re.search(r"[a-z]", v):
            raise ValueError("Password must contain at least one lowercase letter (a–z)")
        if not re.search(r"[0-9]", v):
            raise ValueError("Password must contain at least one number (0–9)")
        if not re.search(r"[^A-Za-z0-9]", v):
            raise ValueError("Password must contain at least one special character (!@#$%^&* etc.)")
        # CMS: no dictionary names or words
        if v.lower() in COMMON_PASSWORDS:
            raise ValueError("Password is too common — choose a less predictable password")
        return v


class LoginRequest(BaseModel):
    email: str
    password: str


# ── helpers ───────────────────────────────────────────────────────────────────

def _make_access_token(user_id: str, email: str) -> str:
    return jwt.encode(
        {"sub": user_id, "email": email, "type": "access",
         "exp": datetime.utcnow() + timedelta(minutes=ACCESS_EXPIRE_MIN),
         "iat": datetime.utcnow()},
        JWT_SECRET, algorithm=ALGORITHM,
    )

def _make_refresh_token(user_id: str) -> str:
    return jwt.encode(
        {"sub": user_id, "type": "refresh",
         "exp": datetime.utcnow() + timedelta(days=REFRESH_EXPIRE_DAYS),
         "iat": datetime.utcnow()},
        JWT_REFRESH_SECRET, algorithm=ALGORITHM,
    )

def _set_refresh_cookie(response: Response, token: str):
    response.set_cookie(
        key="refresh_token", value=token,
        httponly=True,
        secure=False,       # set True when serving over HTTPS in production
        samesite="strict",
        max_age=REFRESH_EXPIRE_DAYS * 86400,
        path="/auth/refresh",
    )

def _user_payload(user: User) -> dict:
    return {"id": str(user.id), "email": user.email, "display_name": user.display_name or ""}


# ── routes ────────────────────────────────────────────────────────────────────

@router.post("/signup", status_code=201)
async def signup(data: SignupRequest, response: Response, db: Session = Depends(get_db)):
    if db.query(User).filter(User.email == data.email).first():
        raise HTTPException(status.HTTP_409_CONFLICT, "Email already registered")

    user = User(
        id=uuid.uuid4(),
        email=data.email,
        hashed_password=_hash_password(data.password),
        display_name=data.display_name or data.email.split("@")[0],
    )
    db.add(user)
    db.commit()
    db.refresh(user)

    _set_refresh_cookie(response, _make_refresh_token(str(user.id)))
    return {"access_token": _make_access_token(str(user.id), user.email),
            "token_type": "bearer", "user": _user_payload(user)}


@router.post("/login")
async def login(data: LoginRequest, response: Response, db: Session = Depends(get_db)):
    user: Optional[User] = db.query(User).filter(
        User.email == data.email.lower().strip()
    ).first()

    # Always verify a hash to prevent user-enumeration via timing
    check_hash = user.hashed_password if user else DUMMY_HASH
    valid = _verify_password(data.password, check_hash)

    if not user or not valid:
        if user:
            user.failed_login_attempts += 1
            if user.failed_login_attempts >= MAX_ATTEMPTS:
                user.locked_until = datetime.utcnow() + timedelta(minutes=LOCKOUT_MIN)
            db.commit()
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid email or password")

    if user.locked_until and user.locked_until > datetime.utcnow():
        mins = int((user.locked_until - datetime.utcnow()).total_seconds() / 60) + 1
        raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS,
                            f"Account locked. Try again in {mins} minute{'s' if mins != 1 else ''}")

    user.failed_login_attempts = 0
    user.locked_until = None
    user.last_login = datetime.utcnow()
    db.commit()

    _set_refresh_cookie(response, _make_refresh_token(str(user.id)))
    return {"access_token": _make_access_token(str(user.id), user.email),
            "token_type": "bearer", "user": _user_payload(user)}


@router.post("/refresh")
async def refresh(request: Request, response: Response, db: Session = Depends(get_db)):
    token = request.cookies.get("refresh_token")
    if not token:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "No refresh token")
    try:
        payload = jwt.decode(token, JWT_REFRESH_SECRET, algorithms=[ALGORITHM])
        if payload.get("type") != "refresh":
            raise JWTError()
        user_id = payload["sub"]
    except JWTError:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid refresh token")

    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "User not found")

    # Rotate refresh token on every use
    _set_refresh_cookie(response, _make_refresh_token(str(user.id)))
    return {"access_token": _make_access_token(str(user.id), user.email),
            "token_type": "bearer", "user": _user_payload(user)}


@router.post("/logout")
async def logout(response: Response):
    response.delete_cookie("refresh_token", path="/auth/refresh")
    return {"message": "Logged out"}


@router.get("/me")
async def me(request: Request, db: Session = Depends(get_db)):
    auth = request.headers.get("Authorization", "")
    if not auth.startswith("Bearer "):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Not authenticated")
    try:
        payload = jwt.decode(auth[7:], JWT_SECRET, algorithms=[ALGORITHM])
        if payload.get("type") != "access":
            raise JWTError()
    except JWTError:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid token")

    user = db.query(User).filter(User.id == payload["sub"]).first()
    if not user:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "User not found")
    return _user_payload(user)
