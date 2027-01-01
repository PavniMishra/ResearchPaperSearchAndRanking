"""PostgreSQL persistence. A random workspace UUID is a bearer capability, not an account."""
import psycopg
from psycopg.types.json import Jsonb

SCHEMA = """
CREATE TABLE IF NOT EXISTS saved_papers (
    workspace_id uuid NOT NULL,
    paper_id text NOT NULL,
    metadata jsonb NOT NULL,
    saved_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (workspace_id, paper_id)
);
"""

class PostgresStore:
    def __init__(self, dsn: str):
        self.dsn = dsn

    def connect(self):
        return psycopg.connect(self.dsn, connect_timeout=5)

    def initialize(self):
        with self.connect() as conn:
            conn.execute(SCHEMA)

    def list(self, workspace):
        with self.connect() as conn:
            return [row[0] for row in conn.execute(
                "SELECT metadata FROM saved_papers WHERE workspace_id = %s ORDER BY saved_at DESC, paper_id",
                (workspace,),
            )]

    def save(self, workspace, paper):
        with self.connect() as conn:
            conn.execute(
                """INSERT INTO saved_papers (workspace_id, paper_id, metadata)
                   VALUES (%s, %s, %s)
                   ON CONFLICT (workspace_id, paper_id) DO UPDATE SET metadata = EXCLUDED.metadata""",
                (workspace, paper.id, Jsonb(paper.model_dump())),
            )
        return paper

    def delete(self, workspace, paper_id):
        with self.connect() as conn:
            return conn.execute(
                "DELETE FROM saved_papers WHERE workspace_id = %s AND paper_id = %s",
                (workspace, paper_id),
            ).rowcount > 0

    def ping(self):
        with self.connect() as conn:
            conn.execute("SELECT 1").fetchone()
