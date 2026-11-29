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
import pandas as pd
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


class Student(db.Model):
    id = db.Column(db.Integer, primary_key=True)
    name = db.Column(db.String(100), nullable=False)
    average = db.Column(db.Float, nullable=True)
    grades = db.relationship("Grade", backref="student", lazy=True, cascade="all, delete-orphan")

    def calculate_average(self):
        if not self.grades:
            return None
        return sum(grade.value for grade in self.grades) / len(self.grades)

    def to_dict(self):
        return {"id": self.id, "name": self.name, "average": self.average}


class Subject(db.Model):
    id = db.Column(db.Integer, primary_key=True)
    name = db.Column(db.String(100), nullable=False)
    coefficient = db.Column(db.Float, nullable=False, default=1.0)
    grades = db.relationship("Grade", backref="subject", lazy=True, cascade="all, delete-orphan")

    def to_dict(self):
        return {"id": self.id, "name": self.name, "coefficient": self.coefficient}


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
            "created_at": self.created_at.isoformat() if self.created_at else None,
        }


@app.template_filter("avg")
def avg_filter(lst):
    if not lst:
        return None
    return sum(lst) / len(lst)


def recalc_student_average(student):
    student.average = student.calculate_average()


def recalc_all_averages():
    for student in Student.query.all():
        recalc_student_average(student)


def compute_stats(students, subjects, grades):
    class_stats = {
        "best_student": {"name": None, "average": 0},
        "worst_student": {"name": None, "average": 20},
        "class_average": 0,
        "total_grades": 0,
    }
    student_averages = {}

    for student in students:
        subject_grades = {}
        total_grade = 0
        total_subjects = 0
        for subject in subjects:
            student_subject_grades = [
                g.value for g in grades if g.student_id == student.id and g.subject_id == subject.id
            ]
            if student_subject_grades:
                subj_avg = sum(student_subject_grades) / len(student_subject_grades)
                subject_grades[subject.id] = subj_avg
                total_grade += subj_avg * (subject.coefficient or 1.0)
                total_subjects += (subject.coefficient or 1.0)

        if total_subjects > 0:
            avg = total_grade / total_subjects
            student_averages[student.id] = {"average": avg, "subject_grades": subject_grades}
            if avg > class_stats["best_student"]["average"]:
                class_stats["best_student"] = {"name": student.name, "average": avg}
            if avg < class_stats["worst_student"]["average"]:
                class_stats["worst_student"] = {"name": student.name, "average": avg}
            class_stats["total_grades"] += total_subjects
            class_stats["class_average"] += total_grade

    if class_stats["total_grades"] > 0:
        class_stats["class_average"] = class_stats["class_average"] / class_stats["total_grades"]
    else:
        class_stats["worst_student"] = {"name": None, "average": 0}

    if class_stats["worst_student"]["average"] == 20 and class_stats["best_student"]["name"] is None:
        class_stats["worst_student"] = {"name": None, "average": 0}

    return student_averages, class_stats


def generate_plot(student_averages, students):
    names = []
    averages = []
    for s in students:
        names.append(s.name)
        avg = student_averages.get(s.id, {}).get("average", 0)
        averages.append(avg or 0)

    plt.figure(figsize=(10, 6))
    plt.bar(names, averages, color="skyblue")
    plt.xlabel("Élèves")
    plt.ylabel("Moyenne")
    plt.title("Moyenne par élève")
    plt.xticks(rotation=45)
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
    return render_template("index.html", students=students, subjects=subjects)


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


@app.route("/add_subject", methods=["POST"])
def add_subject():
    name = (request.form.get("name") or "").strip()
    if not name:
        flash("Le nom de la matière est requis!", "error")
        return redirect(url_for("index"))
    if Subject.query.filter_by(name=name).first():
        flash(f"La matière {name} existe déjà!", "error")
        return redirect(url_for("index"))
    db.session.add(Subject(name=name))
    db.session.commit()
    flash(f"Matière {name} ajoutée avec succès!", "success")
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
        if not 0 <= grade_value <= 20:
            flash("La note doit être comprise entre 0 et 20!", "error")
            return redirect(url_for("index"))
        student = Student.query.get(student_id)
        subject = Subject.query.get(subject_id)
        if not student or not subject:
            flash("Élève ou matière introuvable!", "error")
            return redirect(url_for("index"))
        db.session.add(Grade(value=grade_value, student_id=student_id, subject_id=subject_id))
        db.session.flush()
        recalc_student_average(student)
        db.session.commit()
        flash("Note ajoutée avec succès!", "success")
    except Exception as e:
        db.session.rollback()
        logger.exception("Erreur ajout note")
        flash(f"Erreur lors de l'ajout de la note: {e}", "error")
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
    plot_data = generate_plot(student_averages, students)
    return render_template(
        "results.html",
        students=students,
        subjects=subjects,
        grades=grades,
        plot_data=plot_data,
        student_averages=student_averages,
        class_stats=class_stats,
    )


@app.route("/download_excel")
def download_excel():
    try:
        students = Student.query.order_by(Student.name).all()
        subjects = Subject.query.order_by(Subject.name).all()
        grades = Grade.query.all()
        student_averages, _ = compute_stats(students, subjects, grades)
        data = []
        for student in students:
            row = {"Élève": student.name}
            for subject in subjects:
                subj = student_averages.get(student.id, {}).get("subject_grades", {}).get(subject.id)
                row[subject.name] = round(subj, 2) if subj is not None else ""
            avg = student_averages.get(student.id, {}).get("average")
            row["Moyenne"] = round(avg, 2) if avg is not None else ""
            data.append(row)
        df = pd.DataFrame(data)
        output = BytesIO()
        with pd.ExcelWriter(output, engine="openpyxl") as writer:
            df.to_excel(writer, index=False, sheet_name="Notes")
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
        p.setFont("Helvetica", 10)
        y = height - 90
        students = Student.query.order_by(Student.name).all()
        subjects = Subject.query.order_by(Subject.name).all()
        grades = Grade.query.all()
        student_averages, _ = compute_stats(students, subjects, grades)
        for student in students:
            if y < 80:
                p.showPage()
                p.setFont("Helvetica", 10)
                y = height - 50
            p.setFont("Helvetica-Bold", 11)
            p.drawString(50, y, student.name)
            y -= 16
            p.setFont("Helvetica", 10)
            for subject in subjects:
                subj = student_averages.get(student.id, {}).get("subject_grades", {}).get(subject.id)
                val = f"{subj:.2f}/20" if subj is not None else "N/A"
                p.drawString(70, y, f"{subject.name}: {val}")
                y -= 14
            avg = student_averages.get(student.id, {}).get("average")
            avg_val = f"{avg:.2f}/20" if avg is not None else "N/A"
            p.setFont("Helvetica-Bold", 10)
            p.drawString(70, y, f"Moyenne: {avg_val}")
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
    data = payload.get("data", {})
    try:
        Grade.query.delete()
        Student.query.delete()
        Subject.query.delete()
        db.session.flush()

        student_map = {}
        for s in data.get("students", []):
            obj = Student(name=s["name"])
            db.session.add(obj)
            db.session.flush()
            student_map[s.get("id")] = obj.id

        subject_map = {}
        for s in data.get("subjects", []):
            obj = Subject(name=s["name"], coefficient=float(s.get("coefficient", 1.0) or 1.0))
            db.session.add(obj)
            db.session.flush()
            subject_map[s.get("id")] = obj.id

        for g in data.get("grades", []):
            sid = student_map.get(g.get("student_id"))
            subid = subject_map.get(g.get("subject_id"))
            if sid and subid:
                db.session.add(Grade(student_id=sid, subject_id=subid, value=float(g["value"])))

        db.session.flush()
        recalc_all_averages()
        db.session.commit()
        return jsonify({"status": "ok"})
    except Exception as e:
        db.session.rollback()
        logger.exception("Import error")
        return jsonify({"error": str(e)}), 400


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
        s = Subject(name=name, coefficient=float(payload.get("coefficient", 1.0) or 1.0))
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
        if not 0 <= g.value <= 20:
            return jsonify({"error": "value must be 0..20"}), 400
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
