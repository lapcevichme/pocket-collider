"""SQLite WAL persistence layer for elements, namespaced cached recipes, synonyms, and daily token usage."""

from __future__ import annotations

import json
import sqlite3
import threading
from pathlib import Path

from app.models import Condition, ElementModel
from app.normalize import canonical_pair_key, normalize_text


class ColliderDB:
    """Thread-safe SQLite (WAL) repository for Pocket Collider with versioned recipe cache."""

    def __init__(self, db_path: Path, cache_namespace: str = "v3") -> None:
        self.db_path = db_path
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self.cache_namespace = (cache_namespace or "v3").strip()
        self._recipe_prefix = f"{self.cache_namespace}:"
        self._lock = threading.RLock()
        self._conn = sqlite3.connect(str(self.db_path), check_same_thread=False)
        self._conn.row_factory = sqlite3.Row
        self.synonyms: dict[str, str] = {}
        self.id_to_name: dict[str, str] = {}

    def _namespaced_key(self, recipe_key: str) -> str:
        """Ensure recipe_key is prefixed with '<cache_namespace>:'."""
        if recipe_key.startswith(self._recipe_prefix):
            return recipe_key
        return f"{self._recipe_prefix}{recipe_key}"

    def init_schema(self) -> None:
        """Enable WAL mode, create tables/indexes if absent, and migrate legacy V2 schemas."""
        with self._lock:
            self._conn.execute("PRAGMA journal_mode=WAL;")
            self._conn.execute("PRAGMA synchronous=NORMAL;")
            self._conn.execute("PRAGMA foreign_keys=ON;")
            self._conn.execute("PRAGMA busy_timeout=5000;")

            self._conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS elements (
                    id TEXT PRIMARY KEY,
                    name TEXT NOT NULL,
                    name_norm TEXT NOT NULL,
                    code TEXT NOT NULL,
                    shape TEXT NOT NULL,
                    color_primary TEXT NOT NULL,
                    color_secondary TEXT NOT NULL,
                    behavior TEXT NOT NULL,
                    mass REAL NOT NULL,
                    gravity_scale REAL NOT NULL,
                    radius INTEGER NOT NULL,
                    flavor TEXT NOT NULL,
                    source TEXT NOT NULL DEFAULT 'seed',
                    namespace TEXT NOT NULL DEFAULT 'v3',
                    created_at TEXT NOT NULL DEFAULT (datetime('now'))
                );

                CREATE INDEX IF NOT EXISTS idx_elements_name_norm
                    ON elements(name_norm);

                CREATE TABLE IF NOT EXISTS recipes (
                    recipe_key TEXT PRIMARY KEY,
                    input_a TEXT NOT NULL,
                    input_b TEXT NOT NULL,
                    condition TEXT NOT NULL,
                    result_id TEXT NOT NULL REFERENCES elements(id),
                    source TEXT NOT NULL,
                    is_first_discovery INTEGER NOT NULL DEFAULT 0,
                    created_at TEXT NOT NULL DEFAULT (datetime('now'))
                );

                CREATE TABLE IF NOT EXISTS synonyms (
                    alias TEXT PRIMARY KEY,
                    canonical TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS daily_usage (
                    usage_date TEXT PRIMARY KEY,
                    prompt_tokens INTEGER NOT NULL DEFAULT 0,
                    completion_tokens INTEGER NOT NULL DEFAULT 0,
                    total_tokens INTEGER NOT NULL DEFAULT 0,
                    llm_calls INTEGER NOT NULL DEFAULT 0
                );
                """
            )

            # Migrate pre-V3 elements table on persistent volumes without shadowing V3.
            columns = {
                row["name"]
                for row in self._conn.execute("PRAGMA table_info(elements)").fetchall()
            }
            if "namespace" not in columns:
                self._conn.execute(
                    "ALTER TABLE elements ADD COLUMN namespace TEXT NOT NULL DEFAULT 'v2'"
                )
            self._conn.execute(
                "CREATE INDEX IF NOT EXISTS idx_elements_namespace ON elements(namespace)"
            )

            self._conn.commit()
            self._reload_lookups_locked()

    def _reload_lookups_locked(self) -> None:
        """Refresh in-memory synonyms and active-namespace id->name lookup maps from SQLite."""
        syn_rows = self._conn.execute(
            "SELECT alias, canonical FROM synonyms"
        ).fetchall()
        self.synonyms = {
            normalize_text(row["alias"]): normalize_text(row["canonical"])
            for row in syn_rows
        }

        elem_rows = self._conn.execute(
            "SELECT id, name_norm FROM elements WHERE namespace = ?",
            (self.cache_namespace,),
        ).fetchall()
        self.id_to_name = {
            normalize_text(row["id"]): row["name_norm"] for row in elem_rows
        }

    def seed_from_json(self, seed_path: Path) -> None:
        """Idempotently load elements, synonyms, and namespaced seed recipes from seed_graph.json."""
        if not seed_path.is_file():
            return

        data = json.loads(seed_path.read_text(encoding="utf-8"))
        elements_raw: dict[str, dict] = data.get("elements", {})
        synonyms_raw: dict[str, str] = data.get("synonyms", {})
        recipes_raw: dict[str, str] = data.get("recipes", {})

        with self._lock, self._conn:
            for elem_data in elements_raw.values():
                elem = ElementModel.model_validate(elem_data)
                self._conn.execute(
                    """
                    INSERT INTO elements (
                        id, name, name_norm, code, shape,
                        color_primary, color_secondary, behavior,
                        mass, gravity_scale, radius, flavor, source, namespace
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'seed', ?)
                    ON CONFLICT(id) DO UPDATE SET
                        name = excluded.name,
                        name_norm = excluded.name_norm,
                        code = excluded.code,
                        shape = excluded.shape,
                        color_primary = excluded.color_primary,
                        color_secondary = excluded.color_secondary,
                        behavior = excluded.behavior,
                        mass = excluded.mass,
                        gravity_scale = excluded.gravity_scale,
                        radius = excluded.radius,
                        flavor = excluded.flavor,
                        source = 'seed',
                        namespace = excluded.namespace
                    """,
                    (
                        elem.id,
                        elem.name,
                        normalize_text(elem.name),
                        elem.code,
                        elem.shape,
                        elem.color_primary,
                        elem.color_secondary,
                        elem.behavior,
                        elem.mass,
                        elem.gravity_scale,
                        elem.radius,
                        elem.flavor,
                        self.cache_namespace,
                    ),
                )

            # Sync synonyms cleanly to the active seed_graph.json.
            self._conn.execute("DELETE FROM synonyms")
            for alias, canonical in synonyms_raw.items():
                alias_norm = normalize_text(alias)
                canon_norm = normalize_text(canonical)
                if alias_norm and canon_norm:
                    self._conn.execute(
                        """
                        INSERT INTO synonyms (alias, canonical)
                        VALUES (?, ?)
                        ON CONFLICT(alias) DO UPDATE SET canonical = excluded.canonical
                        """,
                        (alias_norm, canon_norm),
                    )

            self._reload_lookups_locked()

            for raw_key, result_id in recipes_raw.items():
                if result_id not in elements_raw:
                    continue
                pair_part, _, cond_part = raw_key.partition(":")
                a_part, _, b_part = pair_part.partition("+")
                if not a_part or not b_part or cond_part not in ("gentle", "impact", "centrifuge"):
                    continue
                condition: Condition = cond_part  # type: ignore[assignment]
                canonical_key = canonical_pair_key(
                    a_part,
                    b_part,
                    condition,
                    synonyms=self.synonyms,
                    id_to_name=self.id_to_name,
                )
                namespaced_key = self._namespaced_key(canonical_key)
                first, second = sorted((a_part, b_part))
                self._conn.execute(
                    """
                    INSERT INTO recipes (
                        recipe_key, input_a, input_b, condition,
                        result_id, source, is_first_discovery
                    ) VALUES (?, ?, ?, ?, ?, 'seed', 0)
                    ON CONFLICT(recipe_key) DO UPDATE SET
                        input_a = excluded.input_a,
                        input_b = excluded.input_b,
                        condition = excluded.condition,
                        result_id = excluded.result_id
                    WHERE recipes.source = 'seed'
                    """,
                    (namespaced_key, first, second, condition, result_id),
                )

    def _row_to_element(self, row: sqlite3.Row) -> ElementModel:
        return ElementModel(
            id=row["id"],
            name=row["name"],
            code=row["code"],
            shape=row["shape"],
            color_primary=row["color_primary"],
            color_secondary=row["color_secondary"],
            behavior=row["behavior"],
            mass=row["mass"],
            gravity_scale=row["gravity_scale"],
            radius=row["radius"],
            flavor=row["flavor"],
        )

    def get_recipe(self, recipe_key: str) -> ElementModel | None:
        """Fetch cached result element for a canonical recipe key in the active namespace."""
        namespaced = self._namespaced_key(recipe_key)
        with self._lock:
            row = self._conn.execute(
                """
                SELECT e.*
                FROM recipes r
                JOIN elements e ON e.id = r.result_id
                WHERE r.recipe_key = ?
                """,
                (namespaced,),
            ).fetchone()
            return self._row_to_element(row) if row is not None else None

    def get_element_by_term(self, term: str) -> ElementModel | None:
        """Look up an active-namespace element by its id, Russian name, or synonym alias."""
        norm = normalize_text(term)
        with self._lock:
            mapped_name = self.id_to_name.get(norm, norm)
            mapped_name = self.synonyms.get(mapped_name, mapped_name)
            row = self._conn.execute(
                """
                SELECT * FROM elements
                WHERE namespace = ? AND (id = ? OR name_norm = ?)
                LIMIT 1
                """,
                (self.cache_namespace, norm, mapped_name),
            ).fetchone()
            return self._row_to_element(row) if row is not None else None

    def save_llm_reaction(
        self,
        recipe_key: str,
        input_a: str,
        input_b: str,
        condition: Condition,
        element: ElementModel,
    ) -> tuple[ElementModel, bool]:
        """Persist a validated LLM element and namespaced recipe; returns (element, is_first_discovery)."""
        name_norm = normalize_text(element.name)
        first, second = sorted((input_a, input_b))
        namespaced = self._namespaced_key(recipe_key)

        with self._lock, self._conn:
            existing_row = self._conn.execute(
                """
                SELECT * FROM elements
                WHERE namespace = ? AND (id = ? OR name_norm = ?)
                LIMIT 1
                """,
                (self.cache_namespace, element.id, name_norm),
            ).fetchone()

            if existing_row is not None:
                saved_element = self._row_to_element(existing_row)
                is_first = False
            else:
                self._conn.execute(
                    """
                    INSERT INTO elements (
                        id, name, name_norm, code, shape,
                        color_primary, color_secondary, behavior,
                        mass, gravity_scale, radius, flavor, source, namespace
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'llm', ?)
                    ON CONFLICT(id) DO UPDATE SET
                        name = excluded.name,
                        name_norm = excluded.name_norm,
                        code = excluded.code,
                        shape = excluded.shape,
                        color_primary = excluded.color_primary,
                        color_secondary = excluded.color_secondary,
                        behavior = excluded.behavior,
                        mass = excluded.mass,
                        gravity_scale = excluded.gravity_scale,
                        radius = excluded.radius,
                        flavor = excluded.flavor,
                        source = 'llm',
                        namespace = excluded.namespace
                    """,
                    (
                        element.id,
                        element.name,
                        name_norm,
                        element.code,
                        element.shape,
                        element.color_primary,
                        element.color_secondary,
                        element.behavior,
                        element.mass,
                        element.gravity_scale,
                        element.radius,
                        element.flavor,
                        self.cache_namespace,
                    ),
                )
                self.id_to_name[normalize_text(element.id)] = name_norm
                saved_element = element
                is_first = True

            self._conn.execute(
                """
                INSERT INTO recipes (
                    recipe_key, input_a, input_b, condition,
                    result_id, source, is_first_discovery
                ) VALUES (?, ?, ?, ?, ?, 'llm', ?)
                ON CONFLICT(recipe_key) DO NOTHING
                """,
                (namespaced, first, second, condition, saved_element.id, int(is_first)),
            )
            return saved_element, is_first

    def count_recipes(self) -> int:
        """Return total cached/seeded recipes in the active cache namespace."""
        with self._lock:
            row = self._conn.execute(
                "SELECT COUNT(*) AS cnt FROM recipes WHERE substr(recipe_key, 1, ?) = ?",
                (len(self._recipe_prefix), self._recipe_prefix),
            ).fetchone()
            return int(row["cnt"]) if row is not None else 0

    def get_all_elements(self) -> list[ElementModel]:
        """Return all stored elements in the active namespace ordered by creation."""
        with self._lock:
            rows = self._conn.execute(
                "SELECT * FROM elements WHERE namespace = ? ORDER BY rowid ASC",
                (self.cache_namespace,),
            ).fetchall()
            return [self._row_to_element(row) for row in rows]

    def get_daily_usage(self, usage_date: str) -> int:
        """Return total LLM tokens consumed on the given UTC YYYY-MM-DD date."""
        with self._lock:
            row = self._conn.execute(
                "SELECT total_tokens FROM daily_usage WHERE usage_date = ?",
                (usage_date,),
            ).fetchone()
            return int(row["total_tokens"]) if row is not None else 0

    def add_daily_usage(
        self,
        usage_date: str,
        prompt_tokens: int,
        completion_tokens: int,
        total_tokens: int,
    ) -> None:
        """Atomically increment daily LLM token usage counters."""
        with self._lock, self._conn:
            self._conn.execute(
                """
                INSERT INTO daily_usage (
                    usage_date, prompt_tokens, completion_tokens, total_tokens, llm_calls
                ) VALUES (?, ?, ?, ?, 1)
                ON CONFLICT(usage_date) DO UPDATE SET
                    prompt_tokens = prompt_tokens + excluded.prompt_tokens,
                    completion_tokens = completion_tokens + excluded.completion_tokens,
                    total_tokens = total_tokens + excluded.total_tokens,
                    llm_calls = llm_calls + 1
                """,
                (usage_date, prompt_tokens, completion_tokens, total_tokens),
            )

    def get_pragma_journal_mode(self) -> str:
        """Return active SQLite journal_mode pragma (expected 'wal')."""
        with self._lock:
            row = self._conn.execute("PRAGMA journal_mode;").fetchone()
            return str(row[0]).lower() if row is not None else ""

    def close(self) -> None:
        """Close the underlying SQLite connection."""
        with self._lock:
            self._conn.close()
