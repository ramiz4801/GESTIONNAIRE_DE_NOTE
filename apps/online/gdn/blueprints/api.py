"""API JSON (contrat partagé online/offline)."""
from __future__ import annotations

import logging
from datetime import datetime, timezone

from flask import Blueprint, current_app, jsonify, request

from ..backups import create_database_backup
from ..extensions import db
from ..models import Grade, Student, Subject
from ..security import validate_csrf
from ..services.contract import validate_contract
from ..services.grades import compute_stats, normalize_scale

logger = logging.getLogger(__name__)
bp = Blueprint("api", __name__, url_prefix="/api")


@bp.before_request
def _csrf_protect():
    validate_csrf()


@bp.errorhandler(400)
def _bad_request(error):
    description = getattr(error, "description", None) or "Requête invalide"
    return jsonify({"error": description}), 400


@bp.route("/export")
def export():
    students = Student.query.order_by(Student.id).all()
    subjects = Subject.query.order_by(Subject.id).all()
    grades = Grade.query.order_by(Grade.id).all()
    return jsonify(
        {
            "schemaVersion": 1,
            "exportedAt": datetime.now(timezone.utc).isoformat(),
            "data": {
                "students": [student.to_dict() for student in students],
                "subjects": [subject.to_dict() for subject in subjects],
                "grades": [grade.to_dict() for grade in grades],
            },
        }
    )


def _parse_id(value):
    result = int(value)
    if result < 0:
        raise ValueError("invalid id")
    return result


def _parse_created_at(raw):
    if not raw:
        return None
    try:
        created_at = datetime.fromisoformat(str(raw).replace("Z", "+00:00"))
    except ValueError:
        return None
    if created_at.tzinfo is not None:
        created_at = created_at.astimezone(timezone.utc).replace(tzinfo=None)
    return created_at


def _semantic_import(data):
    students_payload = data.get("students", [])
    subjects_payload = data.get("subjects", [])
    grades_payload = data.get("grades", [])

    students, student_ids = [], set()
    for item in students_payload:
        sid = _parse_id(item.get("id"))
        name = str(item.get("name") or "").strip()
        if not name or sid in student_ids:
            raise ValueError("invalid student")
        student_ids.add(sid)
        students.append({"id": sid, "name": name})

    subjects, subject_ids, subject_scales = [], set(), {}
    for item in subjects_payload:
        subid = _parse_id(item.get("id"))
        name = str(item.get("name") or "").strip()
        if item.get("scale") is not None:
            scale = normalize_scale(item.get("scale"))
        else:
            # Ancien format : coefficient libre. On le ramène sur un barème /10 ou /20.
            coefficient = float(item.get("coefficient", 1.0))
            if not (0 < coefficient <= 100):
                raise ValueError("invalid subject")
            scale = 10 if coefficient <= 1 else 20
        if not name or subid in subject_ids:
            raise ValueError("invalid subject")
        subject_ids.add(subid)
        subject_scales[subid] = scale
        subjects.append({"id": subid, "name": name, "scale": scale})

    grades, grade_ids = [], set()
    for item in grades_payload:
        gid = _parse_id(item.get("id"))
        student_id = _parse_id(item.get("student_id"))
        subject_id = _parse_id(item.get("subject_id"))
        value = float(item["value"])
        if (
            gid in grade_ids
            or student_id not in student_ids
            or subject_id not in subject_ids
            or not 0 <= value <= subject_scales[subject_id]
        ):
            raise ValueError("invalid grade")
        grade_ids.add(gid)
        grades.append(
            {
                "id": gid,
                "student_id": student_id,
                "subject_id": subject_id,
                "value": value,
                "created_at": _parse_created_at(item.get("created_at")),
            }
        )
    return students, subjects, grades


def _apply_import(students, subjects, grades):
    Grade.query.delete()
    Student.query.delete()
    Subject.query.delete()
    db.session.flush()

    for student in students:
        db.session.add(Student(id=student["id"], name=student["name"]))
    db.session.flush()
    for subject in subjects:
        db.session.add(
            Subject(id=subject["id"], name=subject["name"], scale=subject["scale"])
        )
    db.session.flush()
    for grade in grades:
        kwargs = {
            "id": grade["id"],
            "student_id": grade["student_id"],
            "subject_id": grade["subject_id"],
            "value": grade["value"],
        }
        if grade["created_at"] is not None:
            kwargs["created_at"] = grade["created_at"]
        db.session.add(Grade(**kwargs))
    db.session.commit()


@bp.route("/import", methods=["POST"])
def import_data():
    payload = request.get_json(silent=True)
    errors = validate_contract(payload)
    if errors:
        return (
            jsonify(
                {
                    "error": "Invalid payload or schemaVersion",
                    "details": errors[:10],
                }
            ),
            400,
        )
    try:
        students, subjects, grades = _semantic_import(payload["data"])
        if current_app.config.get("BACKUP_BEFORE_IMPORT", True):
            create_database_backup(reason="pre-import")
        _apply_import(students, subjects, grades)
        return jsonify({"status": "ok"})
    except (ValueError, KeyError, TypeError) as exc:
        db.session.rollback()
        return jsonify({"error": "Invalid import payload: " + str(exc)}), 400
    except Exception:
        db.session.rollback()
        logger.exception("Import error")
        return jsonify({"error": "Import failed"}), 400


@bp.route("/students", methods=["GET", "POST"])
def students():
    if request.method == "POST":
        payload = request.get_json(silent=True) or {}
        name = (payload.get("name") or "").strip()
        if not name:
            return jsonify({"error": "name required"}), 400
        if Student.query.filter_by(name=name).first():
            return jsonify({"error": "student already exists"}), 409
        student = Student(name=name)
        db.session.add(student)
        db.session.commit()
        return jsonify(student.to_dict()), 201
    return jsonify([student.to_dict() for student in Student.query.order_by(Student.name).all()])


@bp.route("/subjects", methods=["GET", "POST"])
def subjects():
    if request.method == "POST":
        payload = request.get_json(silent=True) or {}
        name = (payload.get("name") or "").strip()
        if not name:
            return jsonify({"error": "name required"}), 400
        if payload.get("scale") is not None:
            scale = normalize_scale(payload.get("scale"))
        else:
            coefficient = float(payload.get("coefficient", 1.0))
            if not (0 < coefficient <= 100):
                return jsonify({"error": "coefficient must be 0..100"}), 400
            scale = 10 if coefficient <= 1 else 20
        if Subject.query.filter_by(name=name).first():
            return jsonify({"error": "subject already exists"}), 409
        subject = Subject(name=name, scale=scale)
        db.session.add(subject)
        db.session.commit()
        return jsonify(subject.to_dict()), 201
    return jsonify([subject.to_dict() for subject in Subject.query.order_by(Subject.name).all()])


@bp.route("/grades", methods=["GET", "POST"])
def grades():
    if request.method == "POST":
        payload = request.get_json(silent=True) or {}
        try:
            student_id = int(payload["student_id"])
            subject_id = int(payload["subject_id"])
            value = float(payload["value"])
        except (KeyError, TypeError, ValueError):
            return jsonify({"error": "student_id, subject_id, value required"}), 400
        subject = db.session.get(Subject, subject_id)
        if not subject:
            return jsonify({"error": "subject not found"}), 404
        if not db.session.get(Student, student_id):
            return jsonify({"error": "student not found"}), 404
        max_scale = normalize_scale(subject.scale)
        if not 0 <= value <= max_scale:
            return jsonify({"error": f"value must be 0..{max_scale}"}), 400
        grade = Grade(student_id=student_id, subject_id=subject_id, value=value)
        db.session.add(grade)
        db.session.commit()
        return jsonify(grade.to_dict()), 201
    return jsonify([grade.to_dict() for grade in Grade.query.order_by(Grade.id).all()])


@bp.route("/stats")
def stats():
    students = Student.query.all()
    subjects = Subject.query.all()
    grades = Grade.query.all()
    student_averages, class_stats = compute_stats(students, subjects, grades)
    return jsonify({"student_averages": student_averages, "class_stats": class_stats})
