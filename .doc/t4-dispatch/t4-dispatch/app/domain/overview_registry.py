"""Capability and data-source registries.

These are placeholders: replace the entries with the real T4 capabilities and
sources (or load them from Postgres). The router only ever sees entries the
current user is allowed to use, and hints it returns are re-checked here.
"""

from dataclasses import dataclass


@dataclass(frozen=True)
class Capability:
    name: str
    description: str
    scope: str  # permission scope required to execute


@dataclass(frozen=True)
class DataSource:
    name: str
    kind: str  # web | api | rag | sql | files
    description: str
    scope: str


CAPABILITIES: dict[str, Capability] = {
    c.name: c
    for c in [
        Capability("create_order", "Create a customer order", "orders:write"),
        Capability("update_inventory", "Adjust inventory levels", "inventory:write"),
        Capability("send_invoice", "Generate and send an invoice", "billing:write"),
    ]
}

DATA_SOURCES: dict[str, DataSource] = {
    s.name: s
    for s in [
        DataSource("docs_rag", "rag", "Company documents (pgvector)", "docs:read"),
        DataSource("sales_sql", "sql", "Sales and orders tables", "sales:read"),
        DataSource("web", "web", "Public web search", "web:read"),
    ]
}


def visible_capabilities(scopes: set[str]) -> list[Capability]:
    return [c for c in CAPABILITIES.values() if c.scope in scopes]


def visible_sources(scopes: set[str]) -> list[DataSource]:
    return [s for s in DATA_SOURCES.values() if s.scope in scopes]
