"""Routes HTML et formulaires de l'application online."""
from __future__ import annotations

import logging
from datetime import datetime

from flask import (
    Blueprint,
    Response,
    flash,
    redirect,
    render_template,
    request,
    send_file,
    url_for,
)

from ..extensions import db
from ..models import Grade, Student, Subject
from ..security import validate_csrf
from ..services.exports import build_excel, build_pdf
from ..services.grades import (
    TARGET_SCALE,
    build_rank_map,
    compute_stats,
    generate_plot,
    normalize_scale,
)

logger = logging.getLogger(__name__)
bp = Blueprint("web", __name__)


@bp.before_request
def _csrf_protect():
    validate_csrf()


@bp.route("/")
def index():
    students = Student.query.order_by(Student.name).all()
    subjects = Subject.query.order_by(Subject.name).all()
    grades = (
        Grade.query.join(Student, Grade.student_id == Student.id)
        .join(Subject, Grade.subject_id == Subject.id)
        .order_by(Student.name, Subject.name, Grade.id)
        .all()
    )
    student_averages, _class_stats = compute_stats(students, subjects, grades)
    return render_template(
        "index.html",
        students=students,
        subjects=subjects,
        grades=grades,
        grade_count=len(grades),
        student_averages=student_averages,
        active_page="index",
    )


@bp.route("/add_student", methods=["POST"])
def add_student():
    name = (request.form.get("name") or "").strip()
    if not name:
        flash("Le nom de l'élève est requis!", "error")
        return redirect(url_for("web.index"))
    if Student.query.filter_by(name=name).first():
        flash(f"L'élève {name} existe déjà!", "error")
        return redirect(url_for("web.index"))
    db.session.add(Student(name=name))
    db.session.commit()
    flash(f"Élève {name} ajouté avec succès!", "success")
    return redirect(url_for("web.index"))


@bp.route("/update_student", methods=["POST"])
def update_student():
    student_id = request.form.get("student_id", type=int)
    name = (request.form.get("name") or "").strip()
    student = db.session.get(Student, student_id) if student_id else None
    if not student:
        flash("Élève introuvable!", "error")
        return redirect(url_for("web.index"))
    if not name:
        flash("Le nom de l'élève est requis!", "error")
        return redirect(url_for("web.index"))
    if len(name) > 100:
        flash("Le nom de l'élève est trop long (100 caractères maximum).", "error")
        return redirect(url_for("web.index"))
    duplicate = Student.query.filter(Student.name == name, Student.id != student.id).first()
    if duplicate:
        flash(f"L'élève {name} existe déjà!", "error")
        return redirect(url_for("web.index"))
    student.name = name
    db.session.commit()
    flash("Nom de l'élève mis à jour!", "success")
    return redirect(url_for("web.index"))


@bp.route("/add_subject", methods=["POST"])
def add_subject():
    name = (request.form.get("name") or "").strip()
    scale = normalize_scale(request.form.get("scale"))
    if not name:
        flash("Le nom de la matière est requis!", "error")
        return redirect(url_for("web.index"))
    if Subject.query.filter_by(name=name).first():
        flash(f"La matière {name} existe déjà!", "error")
        return redirect(url_for("web.index"))
    db.session.add(Subject(name=name, scale=scale))
    db.session.commit()
    flash(f"Matière {name} ajoutée avec succès (barème /{scale})!", "success")
    return redirect(url_for("web.index"))


@bp.route("/update_subject", methods=["POST"])
def update_subject():
    subject_id = request.form.get("subject_id", type=int)
    name = (request.form.get("name") or "").strip()
    subject = db.session.get(Subject, subject_id) if subject_id else None
    if not subject:
        flash("Matière introuvable!", "error")
        return redirect(url_for("web.index"))
    if not name:
        flash("Le nom de la matière est requis!", "error")
        return redirect(url_for("web.index"))
    if len(name) > 100:
        flash("Le nom de la matière est trop long (100 caractères maximum).", "error")
        return redirect(url_for("web.index"))
    duplicate = Subject.query.filter(Subject.name == name, Subject.id != subject.id).first()
    if duplicate:
        flash(f"La matière {name} existe déjà!", "error")
        return redirect(url_for("web.index"))
    subject.name = name
    db.session.commit()
    flash("Nom de la matière mis à jour!", "success")
    return redirect(url_for("web.index"))


@bp.route("/update_subject_scale", methods=["POST"])
def update_subject_scale():
    subject_id = request.form.get("subject_id", type=int)
    subject = db.session.get(Subject, subject_id) if subject_id else None
    if not subject:
        flash("Matière introuvable!", "error")
        return redirect(url_for("web.index"))
    new_scale = normalize_scale(request.form.get("scale"))
    old_scale = normalize_scale(subject.scale)
    if new_scale == old_scale:
        return redirect(url_for("web.index"))
    try:
        ratio = new_scale / old_scale
        for grade in subject.grades:
            grade.value = round(grade.value * ratio, 2)
        subject.scale = new_scale
        db.session.commit()
        flash(f"Barème de {subject.name} passé sur {new_scale} ; notes converties.", "success")
    except Exception as exc:  # pragma: no cover - chemin d'erreur base
        db.session.rollback()
        logger.exception("Erreur changement de barème")
        flash(f"Erreur lors du changement de barème: {exc}", "error")
    return redirect(url_for("web.index"))


@bp.route("/add_grade", methods=["POST"])
def add_grade():
    try:
        student_id = request.form.get("student", type=int)
        subject_id = request.form.get("subject", type=int)
        grade_value = request.form.get("grade", type=float)
        if not all([student_id, subject_id, grade_value is not None]):
            flash("Tous les champs sont requis!", "error")
            return redirect(url_for("web.index"))
        student = db.session.get(Student, student_id)
        subject = db.session.get(Subject, subject_id)
        if not student or not subject:
            flash("Élève ou matière introuvable!", "error")
            return redirect(url_for("web.index"))
        max_scale = normalize_scale(subject.scale)
        if not 0 <= grade_value <= max_scale:
            flash(
                f"La note doit être comprise entre 0 et {max_scale} pour {subject.name}!",
                "error",
            )
            return redirect(url_for("web.index"))
        db.session.add(Grade(value=grade_value, student_id=student_id, subject_id=subject_id))
        db.session.commit()
        flash(f"Note ajoutée avec succès (/{max_scale})!", "success")
    except Exception as exc:  # pragma: no cover - chemin d'erreur base
        db.session.rollback()
        logger.exception("Erreur ajout note")
        flash(f"Erreur lors de l'ajout de la note: {exc}", "error")
    return redirect(url_for("web.index"))


@bp.route("/update_grade", methods=["POST"])
def update_grade():
    grade_id = request.form.get("grade_id", type=int)
    value = request.form.get("value", type=float)
    grade = db.session.get(Grade, grade_id) if grade_id else None
    if not grade:
        flash("Note introuvable!", "error")
        return redirect(url_for("web.index"))
    if value is None:
        flash("La note est requise!", "error")
        return redirect(url_for("web.index"))
    max_scale = normalize_scale(grade.subject.scale)
    if not 0 <= value <= max_scale:
        flash(
            f"La note doit être comprise entre 0 et {max_scale} pour {grade.subject.name}!",
            "error",
        )
        return redirect(url_for("web.index"))
    grade.value = value
    db.session.commit()
    flash("Note mise à jour!", "success")
    return redirect(url_for("web.index"))


@bp.route("/delete_grade", methods=["POST"])
def delete_grade():
    grade_id = request.form.get("grade_id", type=int)
    grade = db.session.get(Grade, grade_id) if grade_id else None
    if not grade:
        flash("Note introuvable!", "error")
        return redirect(url_for("web.index"))
    student_name = grade.student.name if grade.student else "l’élève"
    subject_name = grade.subject.name
    db.session.delete(grade)
    db.session.commit()
    flash(f"Note de {student_name} en {subject_name} supprimée!", "success")
    return redirect(url_for("web.index"))


@bp.route("/delete_student", methods=["POST"])
def delete_student():
    student_id = request.form.get("student_id", type=int)
    student = db.session.get(Student, student_id) if student_id else None
    if not student:
        flash("Élève introuvable!", "error")
        return redirect(url_for("web.index"))
    name = student.name
    db.session.delete(student)
    db.session.commit()
    flash(f"Élève {name} supprimé!", "success")
    return redirect(url_for("web.index"))


@bp.route("/delete_subject", methods=["POST"])
def delete_subject():
    subject_id = request.form.get("subject_id", type=int)
    subject = db.session.get(Subject, subject_id) if subject_id else None
    if not subject:
        flash("Matière introuvable!", "error")
        return redirect(url_for("web.index"))
    name = subject.name
    db.session.delete(subject)
    db.session.commit()
    flash(f"Matière {name} supprimée!", "success")
    return redirect(url_for("web.index"))


@bp.route("/results")
def results():
    students = Student.query.order_by(Student.name).all()
    subjects = Subject.query.order_by(Subject.name).all()
    grades = Grade.query.all()
    student_averages, class_stats = compute_stats(students, subjects, grades)
    ranks = build_rank_map(student_averages)
    plot_data = generate_plot(student_averages, students)
    return render_template(
        "results.html",
        students=students,
        subjects=subjects,
        grades=grades,
        plot_data=plot_data,
        student_averages=student_averages,
        class_stats=class_stats,
        ranks=ranks,
        target_scale=TARGET_SCALE,
        active_page="results",
    )


@bp.route("/about")
def about():
    return render_template("about.html", active_page="about")


@bp.route("/download_excel")
def download_excel():
    try:
        students = Student.query.order_by(Student.name).all()
        subjects = Subject.query.order_by(Subject.name).all()
        grades = Grade.query.all()
        student_averages, _ = compute_stats(students, subjects, grades)
        ranks = build_rank_map(student_averages)
        output = build_excel(students, subjects, grades, student_averages, ranks)
        return send_file(
            output,
            mimetype="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            as_attachment=True,
            download_name=f"notes_{datetime.now().strftime('%Y%m%d_%H%M%S')}.xlsx",
        )
    except Exception as exc:  # pragma: no cover - chemin d'erreur
        logger.exception("Erreur Excel")
        flash(f"Erreur export Excel: {exc}", "error")
        return redirect(url_for("web.results"))


@bp.route("/download_pdf")
def download_pdf():
    try:
        students = Student.query.order_by(Student.name).all()
        subjects = Subject.query.order_by(Subject.name).all()
        grades = Grade.query.all()
        student_averages, _ = compute_stats(students, subjects, grades)
        ranks = build_rank_map(student_averages)
        buffer = build_pdf(students, subjects, student_averages, ranks)
        return send_file(
            buffer,
            mimetype="application/pdf",
            as_attachment=True,
            download_name=f"releve_{datetime.now().strftime('%Y%m%d_%H%M%S')}.pdf",
        )
    except Exception as exc:  # pragma: no cover - chemin d'erreur
        logger.exception("Erreur PDF")
        flash(f"Erreur export PDF: {exc}", "error")
        return redirect(url_for("web.results"))
