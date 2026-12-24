"""Tests automatisés de l'application Flask online (factory, services, API, sécurité)."""
from __future__ import annotations

import base64
import re
import sys
import tempfile
import unittest
from io import BytesIO
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
ONLINE_DIR = ROOT / "apps" / "online"
if str(ONLINE_DIR) not in sys.path:
    sys.path.insert(0, str(ONLINE_DIR))

from flask_migrate import upgrade  # noqa: E402
from sqlalchemy import inspect  # noqa: E402

from gdn import create_app, db  # noqa: E402
from gdn.config import is_loopback_host  # noqa: E402
from gdn.models import Grade, Student, Subject  # noqa: E402
from gdn.services.contract import load_schema, validate_contract  # noqa: E402


class OnlineTestCase(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls._tmp = tempfile.TemporaryDirectory()
        db_path = Path(cls._tmp.name) / "test.db"
        cls.app = create_app(
            {
                "TESTING": True,
                "SECRET_KEY": "test-secret",
                "SQLALCHEMY_DATABASE_URI": f"sqlite:///{db_path}",
                "CSRF_ENABLED": True,
                "AUTH_USERNAME": "",
                "AUTH_PASSWORD": "",
                "AUTH_ALLOW_ANONYMOUS": True,
                "HOST": "127.0.0.1",
                "LOG_LEVEL": "WARNING",
                "BACKUP_DIR": str(Path(cls._tmp.name) / "backups"),
                "BACKUP_BEFORE_IMPORT": False,
            }
        )
        with cls.app.app_context():
            upgrade(directory=str(cls.app.extensions["migrate"].directory))

    @classmethod
    def tearDownClass(cls):
        with cls.app.app_context():
            db.session.remove()
            db.engine.dispose()
        cls._tmp.cleanup()

    def setUp(self):
        self.client = self.app.test_client()
        with self.app.app_context():
            Grade.query.delete()
            Student.query.delete()
            Subject.query.delete()
            db.session.commit()

    # ------------------------------------------------------------------ helpers
    def csrf_token(self, path="/"):
        html = self.client.get(path).get_data(as_text=True)
        match = re.search(r'name="csrf_token" value="([^"]+)"', html)
        self.assertIsNotNone(match, "jeton CSRF absent du formulaire")
        return match.group(1)

    def post_form(self, path, data, token=None, follow=False):
        token = token if token is not None else self.csrf_token()
        payload = dict(data)
        if token is not False:
            payload["csrf_token"] = token
        return self.client.post(path, data=payload, follow_redirects=follow)

    def api_post(self, path, payload, token=None):
        """POST JSON avec jeton CSRF (en-tête X-CSRF-Token) par défaut."""
        headers = {}
        if token is None:
            headers["X-CSRF-Token"] = self.csrf_token()
        elif token is not False:
            headers["X-CSRF-Token"] = token
        return self.client.post(path, json=payload, headers=headers)

    def add_student(self, name):
        response = self.post_form("/add_student", {"name": name})
        self.assertEqual(response.status_code, 302)

    def add_subject(self, name, scale="20"):
        response = self.post_form("/add_subject", {"name": name, "scale": scale})
        self.assertEqual(response.status_code, 302)

    def add_grade(self, student, subject, value):
        response = self.post_form(
            "/add_grade", {"student": str(student), "subject": str(subject), "grade": str(value)}
        )
        self.assertEqual(response.status_code, 302)

    # ------------------------------------------------------------- pages/tests
    def test_pages_et_entetes_de_securite(self):
        for path in ("/", "/results", "/about"):
            response = self.client.get(path)
            self.assertEqual(response.status_code, 200, path)
            self.assertEqual(response.headers["X-Content-Type-Options"], "nosniff")
            self.assertEqual(response.headers["X-Frame-Options"], "DENY")
            self.assertEqual(response.headers["Cross-Origin-Opener-Policy"], "same-origin")
            self.assertEqual(response.headers["Cross-Origin-Resource-Policy"], "same-origin")
            csp = response.headers["Content-Security-Policy"]
            self.assertIn("default-src 'self'", csp)
            self.assertIn("script-src 'self'", csp)
            self.assertIn("style-src 'self'", csp)
            self.assertIn("form-action 'self'", csp)
            self.assertNotIn("unsafe-inline", csp)
            self.assertIn("Referrer-Policy", response.headers)
            html = response.get_data(as_text=True)
            with self.subTest(path=path):
                self.assertIsNone(
                    re.search(r"<script(?![^>]*\bsrc=)[^>]*>", html),
                    "script inline interdit par la CSP",
                )
                self.assertIsNone(
                    re.search(r"\son[a-z]+\s*=", html),
                    "gestionnaire d'événement inline interdit par la CSP",
                )
                self.assertNotIn("<style", html.lower())
        html = self.client.get("/").get_data(as_text=True)
        self.assertIn('name="csrf_token"', html)
        self.assertIn('name="csrf-token"', html)
        self.assertIn("Gestionnaire de Notes", html)

    def test_csrf_obligatoire_sur_api(self):
        response = self.client.post("/api/students", json={"name": "Sans jeton"})
        self.assertEqual(response.status_code, 400)
        self.assertIn("CSRF", response.get_json()["error"])
        response = self.api_post("/api/students", {"name": "Faux"}, token="invalide")
        self.assertEqual(response.status_code, 400)
        self.assertIn("CSRF", response.get_json()["error"])
        with self.app.app_context():
            self.assertEqual(Student.query.count(), 0)
        response = self.api_post("/api/students", {"name": "Avec jeton"})
        self.assertEqual(response.status_code, 201)
        with self.app.app_context():
            self.assertEqual(Student.query.count(), 1)

    def test_csrf_obligatoire_sur_les_formulaires(self):
        response = self.client.post("/add_student", data={"name": "Sans jeton"})
        self.assertEqual(response.status_code, 400)
        token = self.csrf_token()
        response = self.post_form("/add_student", {"name": "Avec jeton"}, token=token)
        self.assertEqual(response.status_code, 302)
        with self.app.app_context():
            self.assertEqual(Student.query.count(), 1)
        # Un jeton invalide est refusé.
        response = self.post_form("/add_student", {"name": "Faux jeton"}, token="invalide")
        self.assertEqual(response.status_code, 400)
        with self.app.app_context():
            self.assertEqual(Student.query.count(), 1)

    def test_gestion_eleves(self):
        self.add_student("Awa Traoré")
        self.add_student("Awa Traoré")  # doublon refusé
        with self.app.app_context():
            self.assertEqual(Student.query.count(), 1)
            student = Student.query.first()
            sid = student.id

        self.post_form("/update_student", {"student_id": str(sid), "name": "Awa T."})
        with self.app.app_context():
            self.assertEqual(db.session.get(Student, sid).name, "Awa T.")
        with self.app.app_context():
            self.assertEqual(Student.query.count(), 1)

        self.post_form("/delete_student", {"student_id": str(sid)})
        with self.app.app_context():
            self.assertIsNone(db.session.get(Student, sid))

    def test_gestion_matieres_et_conversion_de_bareme(self):
        self.add_student("Alice")
        self.add_subject("Mathématiques", "20")
        self.add_subject("Mathématiques", "20")  # doublon refusé
        with self.app.app_context():
            self.assertEqual(Subject.query.count(), 1)
            subject = Subject.query.first()
            student = Student.query.first()
            sid, subid, stu_id = subject.id, subject.id, student.id
        self.add_grade(stu_id, subid, 15)
        self.post_form("/update_subject_scale", {"subject_id": str(sid), "scale": "10"})
        with self.app.app_context():
            subject = db.session.get(Subject, sid)
            self.assertEqual(subject.scale, 10)
            grade = Grade.query.first()
            self.assertAlmostEqual(grade.value, 7.5)
        # Une note /10 hors barème est refusée.
        self.add_grade(stu_id, subid, 15)
        with self.app.app_context():
            self.assertEqual(Grade.query.count(), 1)

    def test_gestion_notes_et_moyenne_ponderee(self):
        self.add_student("Alice")
        self.add_student("Brahim")
        self.add_subject("Mathématiques", "20")
        self.add_subject("Français", "10")
        with self.app.app_context():
            alice = Student.query.filter_by(name="Alice").one()
            brahim = Student.query.filter_by(name="Brahim").one()
            maths = Subject.query.filter_by(name="Mathématiques").one()
            francais = Subject.query.filter_by(name="Français").one()
            ids = (alice.id, brahim.id, maths.id, francais.id)
        a_id, b_id, m_id, f_id = ids
        self.add_grade(a_id, m_id, 15)
        self.add_grade(a_id, f_id, 8)
        self.add_grade(b_id, m_id, 10)

        stats = self.client.get("/api/stats").get_json()
        self.assertAlmostEqual(stats["student_averages"][str(a_id)]["average"], 23 / 3)
        self.assertAlmostEqual(stats["student_averages"][str(b_id)]["average"], 5.0)
        self.assertAlmostEqual(stats["class_stats"]["class_average"], (23 / 3 + 5) / 2)
        self.assertEqual(stats["class_stats"]["best_student"]["name"], "Alice")

        # Mise à jour d'une note avec validation du barème.
        with self.app.app_context():
            grade = Grade.query.filter_by(student_id=a_id, subject_id=f_id).one()
            grade_id = grade.id
        self.post_form("/update_grade", {"grade_id": str(grade_id), "value": "12"})
        with self.app.app_context():
            self.assertEqual(Grade.query.count(), 3)
            self.assertAlmostEqual(db.session.get(Grade, grade_id).value, 8)
        self.post_form("/update_grade", {"grade_id": str(grade_id), "value": "9"})
        with self.app.app_context():
            self.assertAlmostEqual(db.session.get(Grade, grade_id).value, 9)

        # Suppression d'une note puis d'une matière.
        self.post_form("/delete_grade", {"grade_id": str(grade_id)})
        with self.app.app_context():
            self.assertEqual(Grade.query.count(), 2)
        self.post_form("/delete_subject", {"subject_id": str(f_id)})
        with self.app.app_context():
            self.assertEqual(Subject.query.count(), 1)

    def test_page_resultats_et_classement(self):
        self.add_student("Alice")
        self.add_student("Brahim")
        self.add_subject("Mathématiques", "20")
        with self.app.app_context():
            alice = Student.query.filter_by(name="Alice").one()
            brahim = Student.query.filter_by(name="Brahim").one()
            maths = Subject.query.one()
            ids = alice.id, brahim.id, maths.id
        self.add_grade(ids[0], ids[2], 15)
        self.add_grade(ids[1], ids[2], 8)
        html = self.client.get("/results").get_data(as_text=True)
        self.assertIn("Alice", html)
        self.assertIn("7.50", html)
        self.assertIn("4.00", html)
        self.assertIn("data:image/png;base64,", html)

    def test_exports_excel_et_pdf(self):
        self.add_student("Alice")
        self.add_subject("Mathématiques", "20")
        with self.app.app_context():
            alice = Student.query.one()
            maths = Subject.query.one()
            ids = alice.id, maths.id
        self.add_grade(ids[0], ids[1], 15)

        response = self.client.get("/download_excel")
        self.assertEqual(response.status_code, 200)
        self.assertIn("spreadsheetml", response.headers["Content-Type"])
        from openpyxl import load_workbook

        workbook = load_workbook(BytesIO(response.data))
        self.assertEqual(workbook.sheetnames, ["Notes", "Configuration"])
        self.assertEqual(workbook["Notes"]["B5"].value, "Alice")

        response = self.client.get("/download_pdf")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.mimetype, "application/pdf")
        self.assertTrue(response.data.startswith(b"%PDF"))

    def test_api_export_import_aller_retour(self):
        self.add_student("Alice")
        self.add_subject("Français", "10")
        with self.app.app_context():
            alice = Student.query.one()
            francais = Subject.query.one()
            ids = alice.id, francais.id
        self.add_grade(ids[0], ids[1], 8)
        exported = self.client.get("/api/export").get_json()
        self.assertEqual(exported["schemaVersion"], 1)
        self.assertEqual(validate_contract(exported), [])
        student_dict = exported["data"]["students"][0]
        self.assertEqual(set(student_dict), {"id", "name"})
        self.assertEqual(exported["data"]["subjects"][0]["coefficient"], 1.0)

        # Import avec identifiants décalés.
        payload = {
            "schemaVersion": 1,
            "exportedAt": exported["exportedAt"],
            "kind": "gestionnaire-notes-offline-backup",
            "appVersion": "1.5.2",
            "data": {
                "students": [
                    {
                        "id": 101,
                        "name": "Brahim",
                        "class_id": 1,
                        "school_year": "2026-2027",
                        "sex": "M",
                        "birthdate": "2017-11-04",
                        "notes": "",
                    }
                ],
                "subjects": [
                    {
                        "id": 201,
                        "name": "Mathématiques",
                        "class_id": 1,
                        "scale": 20,
                        "coefficient": 2,
                        "counts": True,
                        "rounding": 0,
                    }
                ],
                "grades": [
                    {
                        "id": 301,
                        "student_id": 101,
                        "subject_id": 201,
                        "value": 15,
                        "created_at": "2026-12-01T10:00:00Z",
                    }
                ],
                "classes": [{"id": 1, "name": "CP1", "order": 1}],
                "settings": {
                    "schoolYears": ["2026-2027"],
                    "activeSchoolYear": "2026-2027",
                },
            },
        }
        response = self.api_post("/api/import", payload)
        self.assertEqual(response.status_code, 200, response.get_json())
        exported2 = self.client.get("/api/export").get_json()
        self.assertEqual([s["name"] for s in exported2["data"]["students"]], ["Brahim"])
        self.assertEqual(exported2["data"]["grades"][0]["value"], 15)
        self.assertEqual(validate_contract(exported2), [])

    def test_api_import_ancien_format_coefficient(self):
        payload = {
            "schemaVersion": 1,
            "exportedAt": "2026-12-01T10:00:00Z",
            "data": {
                "students": [{"id": 1, "name": "Alice"}],
                "subjects": [
                    {"id": 1, "name": "Français", "coefficient": 1},
                    {"id": 2, "name": "Mathématiques", "coefficient": 2},
                ],
                "grades": [{"id": 1, "student_id": 1, "subject_id": 2, "value": 15}],
            },
        }
        response = self.api_post("/api/import", payload)
        self.assertEqual(response.status_code, 200, response.get_json())
        subjects = self.client.get("/api/subjects").get_json()
        scales = {s["name"]: s["scale"] for s in subjects}
        self.assertEqual(scales, {"Français": 10, "Mathématiques": 20})

    def test_api_import_invalide_ne_modifie_pas_la_base(self):
        self.add_student("Alice")
        before = self.client.get("/api/export").get_json()
        bad_payloads = [
            None,
            {"schemaVersion": 2, "exportedAt": "2026-12-01T10:00:00Z", "data": {}},
            {
                "schemaVersion": 1,
                "exportedAt": "pas-une-date",
                "data": {"students": [], "subjects": [], "grades": []},
            },
            {
                "schemaVersion": 1,
                "exportedAt": "2026-12-01T10:00:00Z",
                "data": {
                    "students": [{"id": 1, "name": "A"}],
                    "subjects": [{"id": 1, "name": "M", "scale": 10}],
                    "grades": [{"id": 1, "student_id": 1, "subject_id": 1, "value": 15}],
                },
            },
            {
                "schemaVersion": 1,
                "exportedAt": "2026-12-01T10:00:00Z",
                "data": {
                    "students": [{"id": 1, "name": "A"}],
                    "subjects": [{"id": 1, "name": "M", "scale": 20}],
                    "grades": [
                        {"id": 1, "student_id": 1, "subject_id": 99, "value": 15}
                    ],
                },
            },
        ]
        for payload in bad_payloads:
            response = self.api_post("/api/import", payload)
            self.assertEqual(response.status_code, 400, payload)
        after = self.client.get("/api/export").get_json()
        self.assertEqual(after["data"], before["data"])

    def test_api_crud(self):
        response = self.api_post("/api/students", {"name": "Alice"})
        self.assertEqual(response.status_code, 201)
        student = response.get_json()
        self.assertEqual(set(student), {"id", "name"})
        self.assertEqual(self.api_post("/api/students", {"name": ""}).status_code, 400)
        self.assertEqual(self.api_post("/api/students", {"name": "Alice"}).status_code, 409)

        response = self.api_post("/api/subjects", {"name": "Français", "scale": 10})
        self.assertEqual(response.status_code, 201)
        subject = response.get_json()
        self.assertEqual(subject["scale"], 10)

        response = self.api_post(
            "/api/grades",
            {"student_id": student["id"], "subject_id": subject["id"], "value": 11},
        )
        self.assertEqual(response.status_code, 400)
        response = self.api_post(
            "/api/grades",
            {"student_id": student["id"], "subject_id": subject["id"], "value": 8},
        )
        self.assertEqual(response.status_code, 201)
        self.assertEqual(len(self.client.get("/api/grades").get_json()), 1)

    def test_contrat_partage(self):
        schema = load_schema()
        self.assertEqual(schema["properties"]["schemaVersion"]["const"], 1)
        valid = {
            "schemaVersion": 1,
            "exportedAt": "2026-12-21T10:00:00.000Z",
            "kind": "gestionnaire-notes-offline-backup",
            "appVersion": "1.5.2",
            "data": {
                "students": [
                    {
                        "id": 1,
                        "name": "Alice",
                        "class_id": 1,
                        "school_year": "2026-2027",
                        "sex": "F",
                        "birthdate": "2018-03-12",
                        "notes": "",
                    }
                ],
                "subjects": [
                    {
                        "id": 10,
                        "name": "Français",
                        "class_id": 1,
                        "scale": 10,
                        "coefficient": 1,
                        "counts": True,
                        "rounding": 0.5,
                    }
                ],
                "grades": [
                    {"id": 100, "student_id": 1, "subject_id": 10, "value": 7.5}
                ],
                "classes": [{"id": 1, "name": "CP1", "order": 1}],
                "settings": {
                    "schoolYears": ["2026-2027"],
                    "activeSchoolYear": "2026-2027",
                },
            },
        }
        self.assertEqual(validate_contract(valid), [])
        valid["data"]["grades"][0]["value"] = 21
        self.assertTrue(validate_contract(valid))
        valid["data"]["grades"][0]["value"] = 7
        valid["data"]["students"][0]["sex"] = "X"
        self.assertTrue(validate_contract(valid))

    def test_authentification_basique_optionnelle(self):
        self.app.config["AUTH_USERNAME"] = "admin"
        self.app.config["AUTH_PASSWORD"] = "secret"
        try:
            client = self.app.test_client()
            response = client.get("/")
            self.assertEqual(response.status_code, 401)
            self.assertIn("Basic", response.headers["WWW-Authenticate"])
            token = base64.b64encode(b"admin:secret").decode()
            response = client.get("/", headers={"Authorization": f"Basic {token}"})
            self.assertEqual(response.status_code, 200)
            bad = base64.b64encode(b"admin:wrong").decode()
            self.assertEqual(
                client.get("/", headers={"Authorization": f"Basic {bad}"}).status_code, 401
            )
            self.assertEqual(client.get("/api/export").status_code, 401)
        finally:
            self.app.config["AUTH_USERNAME"] = ""
            self.app.config["AUTH_PASSWORD"] = ""

    def test_authentification_par_defaut_et_echec_ferme(self):
        self.app.config["AUTH_ALLOW_ANONYMOUS"] = False
        try:
            for path in ("/", "/api/export"):
                response = self.client.get(path)
                self.assertEqual(response.status_code, 503, path)
            self.app.config["AUTH_USERNAME"] = "admin"
            self.app.config["AUTH_PASSWORD"] = ""
            self.assertEqual(self.client.get("/").status_code, 503)
            self.assertEqual(self.client.get("/api/export").status_code, 503)
        finally:
            self.app.config["AUTH_ALLOW_ANONYMOUS"] = True
            self.app.config["AUTH_USERNAME"] = ""
            self.app.config["AUTH_PASSWORD"] = ""

    def test_demarrage_refuse_configuration_non_sure(self):
        strong = "a" * 64
        base = {
            "TESTING": False,
            "SECRET_KEY": strong,
            "SQLALCHEMY_DATABASE_URI": "sqlite:///:memory:",
            "AUTH_USERNAME": "admin",
            "AUTH_PASSWORD": "mot-de-passe-test",
            "AUTH_ALLOW_ANONYMOUS": False,
            "HOST": "127.0.0.1",
        }
        create_app(dict(base))
        create_app(
            {
                **base,
                "AUTH_USERNAME": "",
                "AUTH_PASSWORD": "",
                "AUTH_ALLOW_ANONYMOUS": True,
            }
        )
        invalid = [
            ({"SECRET_KEY": ""}, "SECRET_KEY"),
            ({"SECRET_KEY": "change-me-in-production"}, "SECRET_KEY"),
            ({"SECRET_KEY": "x" * 31}, "SECRET_KEY"),
            ({"AUTH_USERNAME": "", "AUTH_PASSWORD": ""}, "Authentification requise"),
            ({"AUTH_USERNAME": "", "AUTH_PASSWORD": "secret"}, "ensemble"),
            ({"AUTH_USERNAME": "admin", "AUTH_PASSWORD": ""}, "ensemble"),
            (
                {
                    "AUTH_USERNAME": "",
                    "AUTH_PASSWORD": "",
                    "AUTH_ALLOW_ANONYMOUS": True,
                    "HOST": "0.0.0.0",
                },
                "écoute locale",
            ),
        ]
        for overrides, expected in invalid:
            with self.subTest(overrides=overrides):
                with self.assertRaisesRegex(RuntimeError, expected):
                    create_app({**base, **overrides})

    def test_ecoute_locale_par_defaut(self):
        self.assertTrue(is_loopback_host("127.0.0.1"))
        self.assertTrue(is_loopback_host("localhost"))
        self.assertTrue(is_loopback_host("::1"))
        self.assertFalse(is_loopback_host("0.0.0.0"))
        app_source = (ONLINE_DIR / "app.py").read_text(encoding="utf-8")
        self.assertNotIn("0.0.0.0", app_source)
        self.assertIn('app.config.get("HOST") or "127.0.0.1"', app_source)

    def test_schema_sans_moyenne_stockee_et_sans_creation_automatique(self):
        with self.app.app_context():
            columns = {c["name"] for c in inspect(db.engine).get_columns("student")}
        self.assertEqual(columns, {"id", "name"})
        self.assertFalse(hasattr(Student, "average"))
        app_source = (ONLINE_DIR / "app.py").read_text(encoding="utf-8")
        self.assertNotIn("create_all", app_source)
        self.assertNotIn("init_db", app_source)
        for path in (ONLINE_DIR / "gdn").rglob("*.py"):
            text = path.read_text(encoding="utf-8")
            self.assertNotIn("create_all", text)
            self.assertNotIn("init_db", text)


if __name__ == "__main__":
    unittest.main()
