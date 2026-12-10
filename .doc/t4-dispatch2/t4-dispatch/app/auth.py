"""Supabase JWT verification.

Uses the legacy shared secret (HS256) if SUPABASE_JWT_SECRET is set, otherwise
the project's JWKS endpoint (asymmetric signing keys).
"""

import os
from dataclasses import dataclass

import jwt
from fastapi import Header, HTTPException


@dataclass
class User:
    id: str
    scopes: set[str]


_jwks: jwt.PyJWKClient | None = None


def _decode(token: str) -> dict:
    secret = os.getenv("SUPABASE_JWT_SECRET")
    if secret:
        return jwt.decode(token, secret, algorithms=["HS256"], audience="authenticated")
    global _jwks
    if _jwks is None:
        _jwks = jwt.PyJWKClient(f"{os.environ['SUPABASE_URL']}/auth/v1/.well-known/jwks.json")
    key = _jwks.get_signing_key_from_jwt(token).key
    return jwt.decode(token, key, algorithms=["ES256", "RS256"], audience="authenticated")


async def current_user(authorization: str = Header(default="")) -> User:
    scheme, _, token = authorization.partition(" ")
    if scheme.lower() != "bearer" or not token:
        raise HTTPException(401, "Missing bearer token")
    try:
        claims = _decode(token)
    except jwt.PyJWTError as e:
        raise HTTPException(401, f"Invalid token: {e}")
    # Scopes live in app_metadata (server-controlled), never user_metadata.
    scopes = set(claims.get("app_metadata", {}).get("scopes", []))
    return User(id=claims["sub"], scopes=scopes)
