import os
import base64
import logging
from datetime import datetime, timezone
from io import BytesIO

from dotenv import load_dotenv
from flask import Flask, render_template, request, redirect, url_for, flash, send_file, jsonify
from flask_migrate import Migrate
from flask_sqlalchemy import SQLAlchemy
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from reportlab.lib.pagesizes import letter
from reportlab.pdfgen import canvas

load_dotenv()

BASE_DIR = os.path.abspath(os.path.dirname(__file__))
INSTANCE_DIR = os.path.join(BASE_DIR, "instance")
os.makedirs(INSTANCE_DIR, exist_ok=True)

app = Flask(__name__, instance_path=INSTANCE_DIR, instance_relative_config=True)
app.config["SECRET_KEY"] = os.environ.get("SECRET_KEY", "dev-change-me")
db_url = os.environ.get("DATABASE_URL", f"sqlite:///{os.path.join(INSTANCE_DIR, 'grades.db')}")
app.config["SQLALCHEMY_DATABASE_URI"] = db_url
app.config["SQLALCHEMY_TRACK_MODIFICATIONS"] = False
app.config["MAX_CONTENT_LENGTH"] = 16 * 1024 * 1024

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

db = SQLAlchemy(app)
migrate = Migrate(app, db)


TARGET_SCALE = 10


def normalize_scale(value, default=20):
    """Un barème de matière vaut 10 ou 20 ; toute autre valeur retombe sur 20."""
    try:
        number = int(float(value))
    except (TypeError, ValueError):
        return default
    return 10 if number == 10 else 20


class Student(db.Model):
    id = db.Column(db.Integer, primary_key=True)
    name = db.Column(db.String(100), nullable=False)
    average = db.Column(db.Float, nullable=True)
    grades = db.relationship("Grade", backref="student", lazy=True, cascade="all, delete-orphan")

    def calculate_average(self):
        if not self.grades:
            return None
        return compute_student_average(self)

    def to_dict(self):
        return {"id": self.id, "name": self.name, "average": self.average}


class Subject(db.Model):
    id = db.Column(db.Integer, primary_key=True)
    name = db.Column(db.String(100), nullable=False)
    scale = db.Column(db.Integer, nullable=False, default=20)
    grades = db.relationship("Grade", backref="subject", lazy=True, cascade="all, delete-orphan")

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
    created_at = db.Column(db.DateTime, nullable=False, default=datetime.utcnow)

    def to_dict(self):
        return {
            "id": self.id,
            "value": self.value,
            "student_id": self.student_id,
            "subject_id": self.subject_id,
            "created_at": (self.created_at.replace(tzinfo=timezone.utc).isoformat()
                           if self.created_at else None),
        }


@app.template_filter("avg")
def avg_filter(lst):
    if not lst:
        return None
    return sum(lst) / len(lst)


def compute_student_average(student, subjects=None):
    """Moyenne générale sur 10 : Σ moyennes de matières / Σ coefficients.

    Une matière /20 compte coefficient 2, une matière /10 coefficient 1.
    La moyenne est plafonnée à 10.
    """
    if subjects is None:
        subjects = Subject.query.order_by(Subject.id).all()
    total = 0.0
    weights = 0.0
    for subject in subjects:
        values = [g.value for g in student.grades if g.subject_id == subject.id]
        if values:
            total += sum(values) / len(values)
            weights += subject.coefficient
    if weights == 0:
        return None
    return min(TARGET_SCALE, total / weights)


def recalc_student_average(student):
    student.average = student.calculate_average()


def recalc_all_averages():
    for student in Student.query.all():
        recalc_student_average(student)


def compute_stats(students, subjects, grades):
    class_stats = {
        "best_student": {"name": None, "average": 0},
        "worst_student": {"name": None, "average": 0},
        "class_average": 0,
        "total_grades": 0,
    }
    student_averages = {}
    averages_with_grades = []

    for student in students:
        subject_grades = {}
        total_grade = 0.0
        total_coefficient = 0.0
        for subject in subjects:
            student_subject_grades = [
                g.value for g in grades if g.student_id == student.id and g.subject_id == subject.id
            ]
            if student_subject_grades:
                subj_avg = sum(student_subject_grades) / len(student_subject_grades)
                subject_grades[subject.id] = subj_avg
                total_grade += subj_avg
                total_coefficient += subject.coefficient

        if total_coefficient > 0:
            avg = min(TARGET_SCALE, total_grade / total_coefficient)
            student_averages[student.id] = {"average": avg, "subject_grades": subject_grades}
            averages_with_grades.append((student.name, avg))
            class_stats["total_grades"] += total_coefficient

    if averages_with_grades:
        best_name, best_average = max(averages_with_grades, key=lambda item: item[1])
        worst_name, worst_average = min(averages_with_grades, key=lambda item: item[1])
        class_stats["best_student"] = {"name": best_name, "average": best_average}
        class_stats["worst_student"] = {"name": worst_name, "average": worst_average}
        class_stats["class_average"] = sum(avg for _, avg in averages_with_grades) / len(averages_with_grades)

    return student_averages, class_stats


def generate_plot(student_averages, students):
    names = []
    averages = []
    for s in students:
        names.append(s.name)
        avg = student_averages.get(s.id, {}).get("average", 0)
        averages.append(avg or 0)

    plt.figure(figsize=(10, 5.2))
    bars = plt.bar(names, averages, color="#0f766e", width=0.62)
    plt.xlabel("Élèves", color="#5f7371")
    plt.ylabel("Moyenne sur 10", color="#5f7371")
    plt.title("Moyenne par élève (sur 10)", color="#102a2a", fontsize=13, pad=14)
    plt.ylim(0, TARGET_SCALE)
    plt.xticks(rotation=30, ha="right", color="#3d524f")
    plt.yticks(color="#5f7371")

    ax = plt.gca()
    ax.spines["top"].set_visible(False)
    ax.spines["right"].set_visible(False)
    ax.spines["left"].set_color("#dbe7e5")
    ax.spines["bottom"].set_color("#dbe7e5")
    ax.grid(axis="y", color="#e6efed", linewidth=0.8)
    ax.set_axisbelow(True)

    for bar, average in zip(bars, averages):
        if average > 0:
            ax.text(
                bar.get_x() + bar.get_width() / 2,
                average + 0.15,
                f"{average:.2f}",
                ha="center",
                va="bottom",
                fontsize=8,
                color="#5f7371",
            )

    plt.tight_layout()
    buffer = BytesIO()
    plt.savefig(buffer, format="png")
    buffer.seek(0)
    plot_data = base64.b64encode(buffer.getvalue()).decode("utf-8")
    plt.close()
    return plot_data


@app.route("/")
def index():
    students = Student.query.order_by(Student.name).all()
    subjects = Subject.query.order_by(Subject.name).all()
    grades = (
        Grade.query
        .join(Student, Grade.student_id == Student.id)
        .join(Subject, Grade.subject_id == Subject.id)
        .order_by(Student.name, Subject.name, Grade.id)
        .all()
    )
    grade_count = len(grades)
    return render_template(
        "index.html",
        students=students,
        subjects=subjects,
        grades=grades,
        grade_count=grade_count,
        active_page="index",
    )


@app.route("/add_student", methods=["POST"])
def add_student():
    name = (request.form.get("name") or "").strip()
    if not name:
        flash("Le nom de l'élève est requis!", "error")
        return redirect(url_for("index"))
    if Student.query.filter_by(name=name).first():
        flash(f"L'élève {name} existe déjà!", "error")
        return redirect(url_for("index"))
    db.session.add(Student(name=name))
    db.session.commit()
    flash(f"Élève {name} ajouté avec succès!", "success")
    return redirect(url_for("index"))


@app.route("/update_student", methods=["POST"])
def update_student():
    student_id = request.form.get("student_id", type=int)
    name = (request.form.get("name") or "").strip()
    student = Student.query.get(student_id) if student_id else None
    if not student:
        flash("Élève introuvable!", "error")
        return redirect(url_for("index"))
    if not name:
        flash("Le nom de l'élève est requis!", "error")
        return redirect(url_for("index"))
    if len(name) > 100:
        flash("Le nom de l'élève est trop long (100 caractères maximum).", "error")
        return redirect(url_for("index"))
    duplicate = Student.query.filter(Student.name == name, Student.id != student.id).first()
    if duplicate:
        flash(f"L'élève {name} existe déjà!", "error")
        return redirect(url_for("index"))
    student.name = name
    db.session.commit()
    flash("Nom de l'élève mis à jour!", "success")
    return redirect(url_for("index"))


@app.route("/add_subject", methods=["POST"])
def add_subject():
    name = (request.form.get("name") or "").strip()
    scale = normalize_scale(request.form.get("scale"))
    if not name:
        flash("Le nom de la matière est requis!", "error")
        return redirect(url_for("index"))
    if Subject.query.filter_by(name=name).first():
        flash(f"La matière {name} existe déjà!", "error")
        return redirect(url_for("index"))
    db.session.add(Subject(name=name, scale=scale))
    db.session.commit()
    flash(f"Matière {name} ajoutée avec succès (barème /{scale})!", "success")
    return redirect(url_for("index"))


@app.route("/update_subject", methods=["POST"])
def update_subject():
    subject_id = request.form.get("subject_id", type=int)
    name = (request.form.get("name") or "").strip()
    subject = Subject.query.get(subject_id) if subject_id else None
    if not subject:
        flash("Matière introuvable!", "error")
        return redirect(url_for("index"))
    if not name:
        flash("Le nom de la matière est requis!", "error")
        return redirect(url_for("index"))
    if len(name) > 100:
        flash("Le nom de la matière est trop long (100 caractères maximum).", "error")
        return redirect(url_for("index"))
    duplicate = Subject.query.filter(Subject.name == name, Subject.id != subject.id).first()
    if duplicate:
        flash(f"La matière {name} existe déjà!", "error")
        return redirect(url_for("index"))
    subject.name = name
    db.session.commit()
    flash("Nom de la matière mis à jour!", "success")
    return redirect(url_for("index"))


@app.route("/update_subject_scale", methods=["POST"])
def update_subject_scale():
    subject_id = request.form.get("subject_id", type=int)
    subject = Subject.query.get(subject_id) if subject_id else None
    if not subject:
        flash("Matière introuvable!", "error")
        return redirect(url_for("index"))
    new_scale = normalize_scale(request.form.get("scale"))
    old_scale = normalize_scale(subject.scale)
    if new_scale == old_scale:
        return redirect(url_for("index"))
    try:
        ratio = new_scale / old_scale
        for grade in subject.grades:
            grade.value = round(grade.value * ratio, 2)
        subject.scale = new_scale
        db.session.flush()
        recalc_all_averages()
        db.session.commit()
        flash(f"Barème de {subject.name} passé sur {new_scale} ; notes converties.", "success")
    except Exception as e:
        db.session.rollback()
        logger.exception("Erreur changement de barème")
        flash(f"Erreur lors du changement de barème: {e}", "error")
    return redirect(url_for("index"))


@app.route("/add_grade", methods=["POST"])
def add_grade():
    try:
        student_id = request.form.get("student", type=int)
        subject_id = request.form.get("subject", type=int)
        grade_value = request.form.get("grade", type=float)
        if not all([student_id, subject_id, grade_value is not None]):
            flash("Tous les champs sont requis!", "error")
            return redirect(url_for("index"))
        student = Student.query.get(student_id)
        subject = Subject.query.get(subject_id)
        if not student or not subject:
            flash("Élève ou matière introuvable!", "error")
            return redirect(url_for("index"))
        max_scale = normalize_scale(subject.scale)
        if not 0 <= grade_value <= max_scale:
            flash(f"La note doit être comprise entre 0 et {max_scale} pour {subject.name}!", "error")
            return redirect(url_for("index"))
        db.session.add(Grade(value=grade_value, student_id=student_id, subject_id=subject_id))
        db.session.flush()
        recalc_student_average(student)
        db.session.commit()
        flash(f"Note ajoutée avec succès (/{max_scale})!", "success")
    except Exception as e:
        db.session.rollback()
        logger.exception("Erreur ajout note")
        flash(f"Erreur lors de l'ajout de la note: {e}", "error")
    return redirect(url_for("index"))


@app.route("/update_grade", methods=["POST"])
def update_grade():
    grade_id = request.form.get("grade_id", type=int)
    value = request.form.get("value", type=float)
    grade = Grade.query.get(grade_id) if grade_id else None
    if not grade:
        flash("Note introuvable!", "error")
        return redirect(url_for("index"))
    if value is None:
        flash("La note est requise!", "error")
        return redirect(url_for("index"))
    max_scale = normalize_scale(grade.subject.scale)
    if not 0 <= value <= max_scale:
        flash(f"La note doit être comprise entre 0 et {max_scale} pour {grade.subject.name}!", "error")
        return redirect(url_for("index"))
    grade.value = value
    recalc_student_average(grade.student)
    db.session.commit()
    flash("Note mise à jour!", "success")
    return redirect(url_for("index"))


@app.route("/delete_grade", methods=["POST"])
def delete_grade():
    grade_id = request.form.get("grade_id", type=int)
    grade = Grade.query.get(grade_id) if grade_id else None
    if not grade:
        flash("Note introuvable!", "error")
        return redirect(url_for("index"))
    student = grade.student
    subject_name = grade.subject.name
    db.session.delete(grade)
    db.session.flush()
    if student:
        recalc_student_average(student)
    db.session.commit()
    flash(f"Note de {student.name if student else 'l’élève'} en {subject_name} supprimée!", "success")
    return redirect(url_for("index"))


@app.route("/delete_student", methods=["POST"])
def delete_student():
    student_id = request.form.get("student_id", type=int)
    student = Student.query.get(student_id) if student_id else None
    if not student:
        flash("Élève introuvable!", "error")
        return redirect(url_for("index"))
    name = student.name
    db.session.delete(student)
    db.session.commit()
    flash(f"Élève {name} supprimé!", "success")
    return redirect(url_for("index"))


@app.route("/delete_subject", methods=["POST"])
def delete_subject():
    subject_id = request.form.get("subject_id", type=int)
    subject = Subject.query.get(subject_id) if subject_id else None
    if not subject:
        flash("Matière introuvable!", "error")
        return redirect(url_for("index"))
    name = subject.name
    db.session.delete(subject)
    db.session.flush()
    recalc_all_averages()
    db.session.commit()
    flash(f"Matière {name} supprimée!", "success")
    return redirect(url_for("index"))


@app.route("/results")
def results():
    students = Student.query.order_by(Student.name).all()
    subjects = Subject.query.order_by(Subject.name).all()
    grades = Grade.query.all()
    student_averages, class_stats = compute_stats(students, subjects, grades)
    ranked = sorted(student_averages.items(), key=lambda item: item[1]["average"], reverse=True)
    ranks = {student_id: position for position, (student_id, _) in enumerate(ranked, start=1)}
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


@app.route("/about")
def about():
    return render_template("about.html", active_page="about")


def build_rank_map(student_averages):
    ranked = sorted(student_averages.items(), key=lambda item: item[1]["average"], reverse=True)
    return {student_id: position for position, (student_id, _) in enumerate(ranked, start=1)}


@app.route("/download_excel")
def download_excel():
    try:
        from openpyxl import Workbook
        from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
        from openpyxl.utils import get_column_letter

        students = Student.query.order_by(Student.name).all()
        subjects = Subject.query.order_by(Subject.name).all()
        grades = Grade.query.all()
        student_averages, _ = compute_stats(students, subjects, grades)
        ranks = build_rank_map(student_averages)

        headers = ["N°", "Noms & Prénoms"]
        headers += [f"{subject.name} (/{normalize_scale(subject.scale)})" for subject in subjects]
        headers += ["Total brut", f"Moyenne /{TARGET_SCALE}", "Rang", "Observation"]

        wb = Workbook()
        ws = wb.active
        ws.title = "Notes"

        title_fill = PatternFill("solid", fgColor="0F766E")
        head_fill = PatternFill("solid", fgColor="115E59")
        avg_fill = PatternFill("solid", fgColor="D9F3EF")
        alt_fill = PatternFill("solid", fgColor="F7FBFA")
        thin = Side(style="thin", color="CBD5E1")
        border = Border(left=thin, right=thin, top=thin, bottom=thin)

        ws.merge_cells(start_row=1, start_column=1, end_row=1, end_column=len(headers))
        title_cell = ws.cell(row=1, column=1, value="GESTIONNAIRE DE NOTES - RESULTATS")
        title_cell.font = Font(bold=True, size=14, color="FFFFFF")
        title_cell.fill = title_fill
        title_cell.alignment = Alignment(horizontal="center", vertical="center")
        ws.row_dimensions[1].height = 28

        ws.merge_cells(start_row=2, start_column=1, end_row=2, end_column=len(headers))
        subtitle = ws.cell(
            row=2,
            column=1,
            value=(f"Moyenne générale sur {TARGET_SCALE} : matière /20 coefficient 2, "
                   f"matière /10 coefficient 1 — généré le {datetime.now().strftime('%d/%m/%Y %H:%M')}"),
        )
        subtitle.font = Font(italic=True, size=10, color="0F766E")
        subtitle.alignment = Alignment(horizontal="center")

        for column, header in enumerate(headers, start=1):
            cell = ws.cell(row=4, column=column, value=header)
            cell.font = Font(bold=True, color="FFFFFF", size=10)
            cell.fill = head_fill
            cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
            cell.border = border
        ws.row_dimensions[4].height = 34

        for index, student in enumerate(students, start=1):
            stats = student_averages.get(student.id, {})
            subject_values = stats.get("subject_grades", {})
            row_values = [index, student.name]
            raw_total = 0.0
            for subject in subjects:
                value = subject_values.get(subject.id)
                row_values.append(round(value, 2) if value is not None else "")
                if value is not None:
                    raw_total += value
            average = stats.get("average")
            row_values += [
                round(raw_total, 2) if raw_total else "",
                round(average, 2) if average is not None else "",
                ranks.get(student.id, ""),
                "",
            ]
            excel_row = 4 + index
            for column, value in enumerate(row_values, start=1):
                cell = ws.cell(row=excel_row, column=column, value=value)
                cell.border = border
                cell.alignment = Alignment(horizontal="center" if column != 2 else "left")
                if index % 2 == 0:
                    cell.fill = alt_fill
            avg_cell = ws.cell(row=excel_row, column=len(headers) - 2)
            avg_cell.font = Font(bold=True)
            avg_cell.fill = avg_fill

        ws.freeze_panes = "C5"
        widths = [6, 26] + [18] * len(subjects) + [12, 14, 8, 22]
        for column, width in enumerate(widths, start=1):
            ws.column_dimensions[get_column_letter(column)].width = width

        config = wb.create_sheet("Configuration")
        config.column_dimensions["A"].width = 26
        config.column_dimensions["B"].width = 14
        config.column_dimensions["C"].width = 46
        config["A1"] = "CONFIGURATION DU SYSTÈME"
        config["A1"].font = Font(bold=True, size=13, color="0F766E")
        config["A3"] = "Moyenne générale"
        config["B3"] = f"/{TARGET_SCALE}"
        config["C3"] = "Matière /20 : coefficient 2 ; matière /10 : coefficient 1 ; plafond 10/10"
        config["A5"] = "Nombre de matières"
        config["B5"] = len(subjects)
        config["A7"] = "Matière"
        config["B7"] = "Barème"
        config["C7"] = "Coefficient dans la moyenne générale"
        for cell_ref in ("A7", "B7", "C7"):
            config[cell_ref].font = Font(bold=True, color="FFFFFF")
            config[cell_ref].fill = head_fill
        for offset, subject in enumerate(subjects, start=8):
            scale = normalize_scale(subject.scale)
            config.cell(row=offset, column=1, value=subject.name)
            config.cell(row=offset, column=2, value=f"/{scale}")
            config.cell(row=offset, column=3, value=scale / 10)

        output = BytesIO()
        wb.save(output)
        output.seek(0)
        return send_file(
            output,
            mimetype="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            as_attachment=True,
            download_name=f"notes_{datetime.now().strftime('%Y%m%d_%H%M%S')}.xlsx",
        )
    except Exception as e:
        logger.exception("Erreur Excel")
        flash(f"Erreur export Excel: {e}", "error")
        return redirect(url_for("results"))


@app.route("/download_pdf")
def download_pdf():
    try:
        buffer = BytesIO()
        p = canvas.Canvas(buffer, pagesize=letter)
        width, height = letter
        p.setFont("Helvetica-Bold", 16)
        p.drawString(50, height - 50, "Relevé de notes")
        p.setFont("Helvetica", 9)
        p.drawString(50, height - 68, f"Moyenne générale sur {TARGET_SCALE}")
        y = height - 90
        students = Student.query.order_by(Student.name).all()
        subjects = Subject.query.order_by(Subject.name).all()
        grades = Grade.query.all()
        student_averages, _ = compute_stats(students, subjects, grades)
        ranks = build_rank_map(student_averages)
        for student in students:
            need = 20 + 14 * len(subjects) + 24
            if y - need < 60:
                p.showPage()
                p.setFont("Helvetica", 9)
                y = height - 50
            p.setFont("Helvetica-Bold", 11)
            p.drawString(50, y, student.name)
            y -= 16
            p.setFont("Helvetica", 10)
            for subject in subjects:
                subj = student_averages.get(student.id, {}).get("subject_grades", {}).get(subject.id)
                scale = normalize_scale(subject.scale)
                val = f"{subj:.2f}/{scale}" if subj is not None else "N/A"
                p.drawString(70, y, f"{subject.name}: {val}")
                y -= 14
            avg = student_averages.get(student.id, {}).get("average")
            avg_val = f"{avg:.2f}/{TARGET_SCALE}" if avg is not None else "N/A"
            p.setFont("Helvetica-Bold", 10)
            p.drawString(70, y, f"Moyenne générale: {avg_val}   Rang: {ranks.get(student.id, '-')}")
            y -= 24
        p.save()
        buffer.seek(0)
        return send_file(
            buffer,
            mimetype="application/pdf",
            as_attachment=True,
            download_name=f"releve_{datetime.now().strftime('%Y%m%d_%H%M%S')}.pdf",
        )
    except Exception as e:
        logger.exception("Erreur PDF")
        flash(f"Erreur export PDF: {e}", "error")
        return redirect(url_for("results"))


# --- JSON API (shared contract for online/offline sync) ---

@app.route("/api/export")
def api_export():
    students = Student.query.order_by(Student.id).all()
    subjects = Subject.query.order_by(Subject.id).all()
    grades = Grade.query.order_by(Grade.id).all()
    return jsonify({
        "schemaVersion": 1,
        "exportedAt": datetime.now(timezone.utc).isoformat(),
        "data": {
            "students": [s.to_dict() for s in students],
            "subjects": [s.to_dict() for s in subjects],
            "grades": [g.to_dict() for g in grades],
        },
    })


@app.route("/api/import", methods=["POST"])
def api_import():
    payload = request.get_json(silent=True)
    if not payload or payload.get("schemaVersion") != 1:
        return jsonify({"error": "Invalid payload or schemaVersion"}), 400
    data = payload.get("data")
    if not isinstance(data, dict):
        return jsonify({"error": "data must be an object"}), 400

    students_payload = data.get("students", [])
    subjects_payload = data.get("subjects", [])
    grades_payload = data.get("grades", [])
    if not all(isinstance(x, list) for x in (students_payload, subjects_payload, grades_payload)):
        return jsonify({"error": "students, subjects and grades must be arrays"}), 400

    def parse_id(value):
        result = int(value)
        if result < 0:
            raise ValueError("invalid id")
        return result

    try:
        # Validation complète avant toute écriture : un import invalide ne vide pas la base.
        students, student_ids = [], set()
        for s in students_payload:
            sid = parse_id(s.get("id"))
            name = str(s.get("name") or "").strip()
            if not name or sid in student_ids:
                raise ValueError("invalid student")
            student_ids.add(sid)
            students.append({"id": sid, "name": name})

        subjects, subject_ids, subject_scales = [], set(), {}
        for s in subjects_payload:
            subid = parse_id(s.get("id"))
            name = str(s.get("name") or "").strip()
            if s.get("scale") is not None:
                scale = normalize_scale(s.get("scale"))
            else:
                # Ancien format : coefficient libre. On le ramène sur un barème /10 ou /20.
                coefficient = float(s.get("coefficient", 1.0))
                if not (0 < coefficient <= 100):
                    raise ValueError("invalid subject")
                scale = 10 if coefficient <= 1 else 20
            if not name or subid in subject_ids:
                raise ValueError("invalid subject")
            subject_ids.add(subid)
            subject_scales[subid] = scale
            subjects.append({"id": subid, "name": name, "scale": scale})

        grades, grade_ids = [], set()
        for g in grades_payload:
            gid = parse_id(g.get("id"))
            student_id = parse_id(g.get("student_id"))
            subject_id = parse_id(g.get("subject_id"))
            value = float(g["value"])
            if (gid in grade_ids or student_id not in student_ids or
                    subject_id not in subject_ids or not 0 <= value <= subject_scales[subject_id]):
                raise ValueError("invalid grade")
            created_at = None
            raw_created = g.get("created_at")
            if raw_created:
                try:
                    created_at = datetime.fromisoformat(str(raw_created).replace("Z", "+00:00"))
                    if created_at.tzinfo is not None:
                        created_at = created_at.astimezone(timezone.utc).replace(tzinfo=None)
                except ValueError:
                    created_at = None
            grade_ids.add(gid)
            grades.append({
                "id": gid,
                "student_id": student_id,
                "subject_id": subject_id,
                "value": value,
                "created_at": created_at,
            })

        Grade.query.delete()
        Student.query.delete()
        Subject.query.delete()
        db.session.flush()

        for s in students:
            db.session.add(Student(id=s["id"], name=s["name"]))
        db.session.flush()
        for s in subjects:
            db.session.add(Subject(id=s["id"], name=s["name"], scale=s["scale"]))
        db.session.flush()
        for g in grades:
            kwargs = {
                "id": g["id"],
                "student_id": g["student_id"],
                "subject_id": g["subject_id"],
                "value": g["value"],
            }
            if g["created_at"] is not None:
                kwargs["created_at"] = g["created_at"]
            db.session.add(Grade(**kwargs))

        db.session.flush()
        recalc_all_averages()
        db.session.commit()
        return jsonify({"status": "ok"})
    except (ValueError, KeyError, TypeError) as e:
        db.session.rollback()
        return jsonify({"error": "Invalid import payload: " + str(e)}), 400
    except Exception:
        db.session.rollback()
        logger.exception("Import error")
        return jsonify({"error": "Import failed"}), 400


@app.route("/api/students", methods=["GET", "POST"])
def api_students():
    if request.method == "POST":
        payload = request.get_json(silent=True) or {}
        name = (payload.get("name") or "").strip()
        if not name:
            return jsonify({"error": "name required"}), 400
        s = Student(name=name)
        db.session.add(s)
        db.session.commit()
        return jsonify(s.to_dict()), 201
    return jsonify([s.to_dict() for s in Student.query.order_by(Student.name).all()])


@app.route("/api/subjects", methods=["GET", "POST"])
def api_subjects():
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
        s = Subject(name=name, scale=scale)
        db.session.add(s)
        db.session.commit()
        return jsonify(s.to_dict()), 201
    return jsonify([s.to_dict() for s in Subject.query.order_by(Subject.name).all()])


@app.route("/api/grades", methods=["GET", "POST"])
def api_grades():
    if request.method == "POST":
        payload = request.get_json(silent=True) or {}
        try:
            g = Grade(
                student_id=int(payload["student_id"]),
                subject_id=int(payload["subject_id"]),
                value=float(payload["value"]),
            )
        except Exception:
            return jsonify({"error": "student_id, subject_id, value required"}), 400
        subject = Subject.query.get(g.subject_id)
        if not subject:
            return jsonify({"error": "subject not found"}), 404
        max_scale = normalize_scale(subject.scale)
        if not 0 <= g.value <= max_scale:
            return jsonify({"error": f"value must be 0..{max_scale}"}), 400
        db.session.add(g)
        db.session.flush()
        student = Student.query.get(g.student_id)
        if student:
            recalc_student_average(student)
        db.session.commit()
        return jsonify(g.to_dict()), 201
    return jsonify([g.to_dict() for g in Grade.query.order_by(Grade.id).all()])


@app.route("/api/stats")
def api_stats():
    students = Student.query.all()
    subjects = Subject.query.all()
    grades = Grade.query.all()
    student_averages, class_stats = compute_stats(students, subjects, grades)
    return jsonify({"student_averages": student_averages, "class_stats": class_stats})


def init_db():
    db.create_all()


if __name__ == "__main__":
    with app.app_context():
        init_db()
    debug = os.environ.get("DEBUG", "false").lower() == "true"
    port = int(os.environ.get("PORT", "5000"))
    app.run(host="0.0.0.0", debug=debug, port=port)
