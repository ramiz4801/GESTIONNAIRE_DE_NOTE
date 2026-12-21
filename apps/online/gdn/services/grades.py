"""Service de calcul des moyennes, statistiques et graphiques."""
from __future__ import annotations

import base64
from io import BytesIO

TARGET_SCALE = 10


def normalize_scale(value, default=20):
    """Un barème de matière vaut 10 ou 20 ; toute autre valeur retombe sur 20."""
    try:
        number = int(float(value))
    except (TypeError, ValueError):
        return default
    return 10 if number == 10 else 20


def compute_student_average(student, subjects=None):
    """Moyenne générale sur 10 : Σ moyennes de matières / Σ coefficients.

    Une matière /20 compte coefficient 2, une matière /10 coefficient 1.
    La moyenne est plafonnée à 10.
    """
    if subjects is None:
        from ..models import Subject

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
                g.value
                for g in grades
                if g.student_id == student.id and g.subject_id == subject.id
            ]
            if student_subject_grades:
                subj_avg = sum(student_subject_grades) / len(student_subject_grades)
                subject_grades[subject.id] = subj_avg
                total_grade += subj_avg
                total_coefficient += subject.coefficient

        if total_coefficient > 0:
            avg = min(TARGET_SCALE, total_grade / total_coefficient)
            student_averages[student.id] = {
                "average": avg,
                "subject_grades": subject_grades,
            }
            averages_with_grades.append((student.name, avg))
            class_stats["total_grades"] += total_coefficient

    if averages_with_grades:
        best_name, best_average = max(averages_with_grades, key=lambda item: item[1])
        worst_name, worst_average = min(averages_with_grades, key=lambda item: item[1])
        class_stats["best_student"] = {"name": best_name, "average": best_average}
        class_stats["worst_student"] = {"name": worst_name, "average": worst_average}
        class_stats["class_average"] = sum(avg for _, avg in averages_with_grades) / len(
            averages_with_grades
        )

    return student_averages, class_stats


def build_rank_map(student_averages):
    ranked = sorted(
        student_averages.items(), key=lambda item: item[1]["average"], reverse=True
    )
    return {
        student_id: position for position, (student_id, _) in enumerate(ranked, start=1)
    }


def generate_plot(student_averages, students):
    import matplotlib

    matplotlib.use("Agg")
    import matplotlib.pyplot as plt

    names = []
    averages = []
    for student in students:
        names.append(student.name)
        avg = student_averages.get(student.id, {}).get("average", 0)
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
