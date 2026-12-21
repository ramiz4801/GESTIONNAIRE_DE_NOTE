"""Modèles SQLAlchemy de l'application online."""
from __future__ import annotations

from datetime import datetime, timezone

from .extensions import db
from .services.grades import compute_student_average, normalize_scale


class Student(db.Model):
    id = db.Column(db.Integer, primary_key=True)
    name = db.Column(db.String(100), nullable=False)
    grades = db.relationship(
        "Grade", backref="student", lazy=True, cascade="all, delete-orphan"
    )

    def calculate_average(self):
        return compute_student_average(self)

    def to_dict(self):
        return {"id": self.id, "name": self.name}


class Subject(db.Model):
    id = db.Column(db.Integer, primary_key=True)
    name = db.Column(db.String(100), nullable=False)
    scale = db.Column(db.Integer, nullable=False, default=20)
    grades = db.relationship(
        "Grade", backref="subject", lazy=True, cascade="all, delete-orphan"
    )

    @property
    def coefficient(self):
        """Coefficient de la moyenne générale : 2 pour /20, 1 pour /10."""
        return normalize_scale(self.scale) / 10

    def to_dict(self):
        return {
            "id": self.id,
            "name": self.name,
            "scale": normalize_scale(self.scale),
            # Conservé pour l'interopérabilité des anciens clients JSON.
            "coefficient": self.coefficient,
        }


class Grade(db.Model):
    id = db.Column(db.Integer, primary_key=True)
    value = db.Column(db.Float, nullable=False)
    student_id = db.Column(db.Integer, db.ForeignKey("student.id"), nullable=False)
    subject_id = db.Column(db.Integer, db.ForeignKey("subject.id"), nullable=False)
    created_at = db.Column(
        db.DateTime, nullable=False, default=lambda: datetime.now(timezone.utc).replace(tzinfo=None)
    )

    def to_dict(self):
        return {
            "id": self.id,
            "value": self.value,
            "student_id": self.student_id,
            "subject_id": self.subject_id,
            "created_at": (
                self.created_at.replace(tzinfo=timezone.utc).isoformat()
                if self.created_at
                else None
            ),
        }
