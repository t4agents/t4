from dataclasses import dataclass, field


@dataclass
class UserContext:
    """Who is making this request. Built by the API layer from the verified JWT."""

    user_id: str
    request_id: str
    scopes: set[str] = field(default_factory=set)


@dataclass
class User:
    id: str
    scopes: set[str]
