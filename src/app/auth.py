"""Firebase ID Token Verification + Development X-Demo-Role Guard."""

from __future__ import annotations

import os
from dataclasses import dataclass
from typing import Iterable

from dotenv import load_dotenv
from fastapi import Header, HTTPException, status

load_dotenv()

ALLOWED_ROLES = {"dlsa_officer", "courtmaster", "judge", "admin", "public"}


@dataclass
class AuthContext:
    user_id: str
    email: str
    role: str
    district_code: str
    auth_mode: str


def _verify_firebase_token(token: str, project_id: str) -> AuthContext | None:
    """Verify Firebase JWT when FIREBASE_PROJECT_ID is configured."""
    try:
        import firebase_admin
        from firebase_admin import auth as fb_auth

        if not firebase_admin._apps:
            firebase_admin.initialize_app(options={"projectId": project_id})
        decoded = fb_auth.verify_id_token(token)
        return AuthContext(
            user_id=str(decoded.get("uid", "firebase-user")),
            email=str(decoded.get("email", "")),
            role=str(decoded.get("role", "dlsa_officer")),
            district_code=str(decoded.get("district_code", "ALL")),
            auth_mode="firebase",
        )
    except Exception:
        return None


def get_current_user(
    authorization: str | None = Header(default=None),
    x_demo_role: str | None = Header(default=None, alias="X-Demo-Role"),
    x_demo_district: str | None = Header(default="ALL", alias="X-Demo-District"),
) -> AuthContext:
    """Resolve authenticated user from Firebase Bearer token or local X-Demo-Role header."""
    project_id = os.getenv("FIREBASE_PROJECT_ID", "").strip()
    if project_id and authorization and authorization.lower().startswith("bearer "):
        token = authorization.split(" ", 1)[1].strip()
        ctx = _verify_firebase_token(token, project_id)
        if ctx is None:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid or expired Firebase ID token.",
            )
        return ctx

    # Graceful development mode when FIREBASE_PROJECT_ID is not configured
    demo_role = (x_demo_role or "dlsa_officer").strip().lower()
    if demo_role not in ALLOWED_ROLES:
        demo_role = "dlsa_officer"
    return AuthContext(
        user_id=f"demo-{demo_role}",
        email=f"{demo_role}@odishajudiciary.local",
        role=demo_role,
        district_code=(x_demo_district or "ALL").upper(),
        auth_mode="demo_header" if x_demo_role else "local_sandbox",
    )


def require_roles(allowed: Iterable[str]):
    allowed_set = set(allowed)

    def _guard(ctx: AuthContext) -> AuthContext:
        if ctx.role not in allowed_set:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Role '{ctx.role}' lacks permission. Allowed: {sorted(allowed_set)}",
            )
        return ctx

    return _guard
