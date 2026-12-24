"""Tests du Lot 4 : journalisation JSON, limitation des tentatives, sauvegardes."""
from __future__ import annotations

import base64
import hashlib
import json
import os
import sqlite3
import sys
import tempfile
import time
import unittest
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parents[2]
ONLINE_DIR = ROOT / "apps" / "online"
if str(ONLINE_DIR) not in sys.path:
    sys.path.insert(0, str(ONLINE_DIR))

from flask_migrate import upgrade  # noqa: E402

from gdn import create_app, db  # noqa: E402
from gdn.backups import create_database_backup  # noqa: E402
from gdn.config import _env_int  # noqa: E402
from gdn.models import Grade, Student, Subject  # noqa: E402
from gdn.rate_limit import AuthRateLimiter  # noqa: E402
from gdn.security import reset_auth_rate_limiter  # noqa: E402

AUTH_USER = "admin"
AUTH_PASSWORD = "mot-de-passe-test"


def basic_header(username: str = AUTH_USER, password: str = AUTH_PASSWORD) -> dict[str, str]:
    token = base64.b64encode(f"{username}:{password}".encode("utf-8")).decode("ascii")
    return {"Authorization": f"Basic {token}"}


def import_payload(student_name: str) -> dict:
    return {
        "schemaVersion": 1,
        "exportedAt": "2026-12-01T10:00:00Z",
        "data": {
            "students": [{"id": 1, "name": student_name}],
            "subjects": [],
            "grades": [],
        },
    }


class RateLimiterTestCase(unittest.TestCase):
    def test_fenetre_glissante_et_reinitialisation(self):
        now = [100.0]
        limiter = AuthRateLimiter(clock=lambda: now[0])
        self.assertEqual(limiter.retry_after("client", 2, 60), 0)
        limiter.record_failure("client", 60)
        now[0] = 110.0
        self.assertEqual(limiter.retry_after("client", 2, 60), 0)
        limiter.record_failure("client", 60)
        self.assertEqual(limiter.retry_after("client", 2, 60), 50)
        # Une autre clé n'est pas affectée.
        self.assertEqual(limiter.retry_after("autre", 2, 60), 0)
        # La première tentative sort de la fenêtre.
        now[0] = 160.1
        self.assertEqual(limiter.retry_after("client", 2, 60), 0)
        limiter.reset("client")
        limiter.record_failure("client", 60)
        self.assertEqual(limiter.retry_after("client", 2, 60), 0)
        # Limitation désactivée (max <= 0).
        self.assertEqual(limiter.retry_after("client", 0, 60), 0)


class OperationsTestCase(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls._tmp = tempfile.TemporaryDirectory()
        tmp = Path(cls._tmp.name)
        cls.db_path = tmp / "test-ops.db"
        cls.backup_dir = tmp / "backups"
        cls.log_path = tmp / "gdn.log"
        cls.app = create_app(
            {
                "TESTING": True,
                "SECRET_KEY": "test-secret-operations",
                "SQLALCHEMY_DATABASE_URI": f"sqlite:///{cls.db_path}",
                "AUTH_USERNAME": AUTH_USER,
                "AUTH_PASSWORD": AUTH_PASSWORD,
                "AUTH_ALLOW_ANONYMOUS": False,
                "CSRF_ENABLED": False,
                "HOST": "127.0.0.1",
                "LOG_LEVEL": "INFO",
                "LOG_FILE": str(cls.log_path),
                "BACKUP_DIR": str(cls.backup_dir),
                "BACKUP_KEEP": 3,
                "BACKUP_BEFORE_IMPORT": True,
                "AUTH_RATE_LIMIT_MAX": 3,
                "AUTH_RATE_LIMIT_WINDOW": 60,
            }
        )
        with cls.app.app_context():
            upgrade(directory=str(cls.app.extensions["migrate"].directory))

    @classmethod
    def tearDownClass(cls):
        import logging

        logger = logging.getLogger("gdn")
        for handler in list(logger.handlers):
            logger.removeHandler(handler)
            handler.close()
        with cls.app.app_context():
            db.session.remove()
            db.engine.dispose()
        cls._tmp.cleanup()

    def setUp(self):
        reset_auth_rate_limiter()
        self.client = self.app.test_client()
        with self.app.app_context():
            Grade.query.delete()
            Student.query.delete()
            Subject.query.delete()
            db.session.commit()
        if self.backup_dir.exists():
            for path in self.backup_dir.glob("*"):
                path.unlink()

    # ------------------------------------------------------------------ helpers
    def log_lines(self) -> list[str]:
        if not self.log_path.exists():
            return []
        return [
            line for line in self.log_path.read_text(encoding="utf-8").splitlines() if line.strip()
        ]

    def log_events_since(self, offset: int) -> list[tuple[str, dict]]:
        entries = []
        for line in self.log_lines()[offset:]:
            payload = json.loads(line)
            entries.append((line, payload))
        return entries

    def backups(self) -> list[Path]:
        if not self.backup_dir.exists():
            return []
        return sorted(self.backup_dir.glob("gdn-*.db"))

    def add_student(self, name: str) -> int:
        response = self.client.post(
            "/api/students", json={"name": name}, headers=basic_header()
        )
        self.assertEqual(response.status_code, 201, response.get_data(as_text=True))
        return response.get_json()["id"]

    # ------------------------------------------------------------------- tests
    def test_journalisation_json_et_correlation(self):
        raw_lines = self.log_lines()
        startups = [payload for line, payload in self.log_events_since(0) if payload.get("event") == "startup"]
        self.assertTrue(startups, "événement startup absent du journal")
        self.assertEqual(startups[-1]["auth_mode"], "basic")
        self.assertEqual(startups[-1]["host"], "127.0.0.1")
        self.assertNotIn(AUTH_PASSWORD, "\n".join(raw_lines))
        self.assertNotIn("test-secret-operations", "\n".join(raw_lines))

        offset = len(self.log_lines())
        headers = {**basic_header(), "X-Request-ID": "req-test-123"}
        response = self.client.get("/api/export", headers=headers)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.headers["X-Request-ID"], "req-test-123")

        entries = self.log_events_since(offset)
        request_events = [payload for _, payload in entries if payload.get("event") == "request"]
        self.assertTrue(request_events)
        event = request_events[-1]
        self.assertEqual(event["method"], "GET")
        self.assertEqual(event["path"], "/api/export")
        self.assertEqual(event["status"], 200)
        self.assertEqual(event["request_id"], "req-test-123")
        self.assertIsInstance(event["duration_ms"], (int, float))
        for key in ("ts", "level", "logger", "event", "message"):
            self.assertIn(key, event)
        raw = "\n".join(line for line, _ in entries)
        self.assertNotIn("Basic ", raw)
        self.assertNotIn(AUTH_PASSWORD, raw)

        # Identifiant entrant jugé dangereux : remplacé par un identifiant généré.
        response = self.client.get(
            "/api/export", headers={**basic_header(), "X-Request-ID": "bad id/with spaces"}
        )
        self.assertEqual(response.status_code, 200)
        self.assertRegex(response.headers["X-Request-ID"], r"^[0-9a-f]{32}$")
        self.assertNotEqual(response.headers["X-Request-ID"], "bad id/with spaces")

    def test_limitation_des_tentatives_et_reussite_reinitialise(self):
        bad = basic_header(password="mauvais")
        good = basic_header()

        for _ in range(2):
            response = self.client.get("/", headers=bad)
            self.assertEqual(response.status_code, 401)
            self.assertIn("Basic", response.headers["WWW-Authenticate"])

        # Une authentification réussie remet le compteur à zéro.
        self.assertEqual(self.client.get("/", headers=good).status_code, 200)

        for _ in range(3):
            response = self.client.get("/", headers=bad)
            self.assertEqual(response.status_code, 401)
            self.assertIn("Basic", response.headers["WWW-Authenticate"])

        offset = len(self.log_lines())
        blocked = self.client.get("/", headers=good)
        self.assertEqual(blocked.status_code, 429)
        self.assertIn("Trop de tentatives", blocked.get_data(as_text=True))
        retry_after = int(blocked.headers["Retry-After"])
        self.assertGreater(retry_after, 0)
        self.assertLessEqual(retry_after, 60)
        # Même avec de bons identifiants, la clé reste bloquée jusqu'à la fenêtre.
        self.assertEqual(self.client.get("/api/export", headers=good).status_code, 429)

        payloads = [payload for _, payload in self.log_events_since(offset)]
        rate_limited = [p for p in payloads if p.get("event") == "auth_rate_limited"]
        self.assertTrue(rate_limited)
        self.assertEqual(rate_limited[-1]["reason"], "rate_limited")
        self.assertGreaterEqual(rate_limited[-1]["retry_after"], 1)
        raw = self.log_path.read_text(encoding="utf-8")
        self.assertNotIn(AUTH_PASSWORD, raw)
        self.assertNotIn("mauvais", raw)

    def test_sauvegarde_sqlite_rotation_et_cli(self):
        self.add_student("Alice")

        offset = len(self.log_lines())
        with self.app.app_context():
            path = create_database_backup(reason="test-manuel")
        self.assertIsNotNone(path)
        assert path is not None
        self.assertTrue(path.exists())
        self.assertTrue(path.name.startswith("gdn-"))
        self.assertTrue(path.name.endswith("-test-manuel.db"))

        conn = sqlite3.connect(path)
        try:
            self.assertEqual(conn.execute("PRAGMA quick_check").fetchone()[0], "ok")
            names = [row[0] for row in conn.execute("SELECT name FROM student")]
        finally:
            conn.close()
        self.assertEqual(names, ["Alice"])

        events = [
            payload
            for _, payload in self.log_events_since(offset)
            if payload.get("event") == "backup_created"
        ]
        self.assertTrue(events)
        event = events[-1]
        self.assertEqual(event["backup_reason"], "test-manuel")
        self.assertEqual(event["sha256"], hashlib.sha256(path.read_bytes()).hexdigest())
        self.assertEqual(event["size"], path.stat().st_size)
        self.assertEqual(event["file"], str(path))

        # Rotation : seules les BACKUP_KEEP (3) sauvegardes les plus récentes restent.
        for index in range(4):
            time.sleep(0.01)
            with self.app.app_context():
                create_database_backup(reason=f"rotation-{index}")
        self.assertEqual(len(self.backups()), 3)

        # Commande d'exploitation : `flask backup-db`.
        runner = self.app.test_cli_runner()
        time.sleep(0.01)
        result = runner.invoke(args=["backup-db", "--reason", "cli-test"])
        self.assertEqual(result.exit_code, 0, result.output)
        self.assertIn("Sauvegarde créée", result.output)
        kept = self.backups()
        self.assertEqual(len(kept), 3)
        self.assertTrue(any(path.name.endswith("-cli-test.db") for path in kept))

    def test_sauvegarde_avant_import_et_import_invalide(self):
        self.add_student("Alice")
        self.assertEqual(self.backups(), [])

        # Import invalide : aucune sauvegarde ni modification.
        invalid = {"schemaVersion": 1, "exportedAt": "2026-12-01T10:00:00Z", "data": {}}
        offset = len(self.log_lines())
        response = self.client.post("/api/import", json=invalid, headers=basic_header())
        self.assertEqual(response.status_code, 400)
        self.assertEqual(self.backups(), [])
        self.assertEqual(self.client.get("/api/students", headers=basic_header()).get_json()[0]["name"], "Alice")

        # Import valide : sauvegarde pré-import contenant l'état précédent.
        response = self.client.post(
            "/api/import", json=import_payload("Brahim"), headers=basic_header()
        )
        self.assertEqual(response.status_code, 200, response.get_data(as_text=True))
        backups = self.backups()
        self.assertEqual(len(backups), 1)
        self.assertTrue(backups[0].name.endswith("-pre-import.db"))
        conn = sqlite3.connect(backups[0])
        try:
            names = [row[0] for row in conn.execute("SELECT name FROM student")]
        finally:
            conn.close()
        self.assertEqual(names, ["Alice"])
        self.assertEqual(
            [s["name"] for s in self.client.get("/api/students", headers=basic_header()).get_json()],
            ["Brahim"],
        )
        events = [
            payload
            for _, payload in self.log_events_since(offset)
            if payload.get("event") == "backup_created"
        ]
        self.assertTrue(events)
        self.assertEqual(events[-1]["backup_reason"], "pre-import")

        # Sauvegarde désactivable explicitement.
        self.app.config["BACKUP_BEFORE_IMPORT"] = False
        try:
            response = self.client.post(
                "/api/import", json=import_payload("Chloé"), headers=basic_header()
            )
            self.assertEqual(response.status_code, 200)
            self.assertEqual(len(self.backups()), 1)
        finally:
            self.app.config["BACKUP_BEFORE_IMPORT"] = True

    def test_lecture_entiers_environnement(self):
        with mock.patch.dict(os.environ, {}, clear=False):
            os.environ.pop("GDN_TEST_INT", None)
            self.assertEqual(_env_int("GDN_TEST_INT", 7, minimum=1), 7)
        with mock.patch.dict(os.environ, {"GDN_TEST_INT": "12"}, clear=False):
            self.assertEqual(_env_int("GDN_TEST_INT", 7, minimum=1), 12)
        with mock.patch.dict(os.environ, {"GDN_TEST_INT": "abc"}, clear=False):
            with self.assertRaisesRegex(RuntimeError, "doit être un entier"):
                _env_int("GDN_TEST_INT", 7, minimum=1)
        with mock.patch.dict(os.environ, {"GDN_TEST_INT": "0"}, clear=False):
            with self.assertRaisesRegex(RuntimeError, "supérieur ou égal"):
                _env_int("GDN_TEST_INT", 7, minimum=1)


if __name__ == "__main__":
    unittest.main()
