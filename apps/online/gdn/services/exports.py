"""Génération des exports Excel et PDF."""
from __future__ import annotations

from datetime import datetime
from io import BytesIO

from .grades import TARGET_SCALE, normalize_scale


def build_excel(students, subjects, grades, student_averages, ranks):
    from openpyxl import Workbook
    from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
    from openpyxl.utils import get_column_letter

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
        value=(
            f"Moyenne générale sur {TARGET_SCALE} : matière /20 coefficient 2, "
            f"matière /10 coefficient 1 — généré le {datetime.now().strftime('%d/%m/%Y %H:%M')}"
        ),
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
            cell.alignment = Alignment(
                horizontal="center" if column != 2 else "left"
            )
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
    return output


def build_pdf(students, subjects, student_averages, ranks):
    from reportlab.lib.pagesizes import letter
    from reportlab.pdfgen import canvas

    buffer = BytesIO()
    pdf = canvas.Canvas(buffer, pagesize=letter)
    _width, height = letter
    pdf.setFont("Helvetica-Bold", 16)
    pdf.drawString(50, height - 50, "Relevé de notes")
    pdf.setFont("Helvetica", 9)
    pdf.drawString(50, height - 68, f"Moyenne générale sur {TARGET_SCALE}")
    y = height - 90
    for student in students:
        need = 20 + 14 * len(subjects) + 24
        if y - need < 60:
            pdf.showPage()
            pdf.setFont("Helvetica", 9)
            y = height - 50
        pdf.setFont("Helvetica-Bold", 11)
        pdf.drawString(50, y, student.name)
        y -= 16
        pdf.setFont("Helvetica", 10)
        for subject in subjects:
            subj = (
                student_averages.get(student.id, {})
                .get("subject_grades", {})
                .get(subject.id)
            )
            scale = normalize_scale(subject.scale)
            val = f"{subj:.2f}/{scale}" if subj is not None else "N/A"
            pdf.drawString(70, y, f"{subject.name}: {val}")
            y -= 14
        avg = student_averages.get(student.id, {}).get("average")
        avg_val = f"{avg:.2f}/{TARGET_SCALE}" if avg is not None else "N/A"
        pdf.setFont("Helvetica-Bold", 10)
        pdf.drawString(
            70, y, f"Moyenne générale: {avg_val}   Rang: {ranks.get(student.id, '-')}"
        )
        y -= 24
    pdf.save()
    buffer.seek(0)
    return buffer
