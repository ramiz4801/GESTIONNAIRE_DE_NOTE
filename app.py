from flask import Flask, render_template, request, redirect, url_for, flash, send_file, jsonify
from flask_sqlalchemy import SQLAlchemy
import matplotlib
matplotlib.use('Agg')  # Utiliser le backend non interactif
import matplotlib.pyplot as plt
from io import BytesIO
import base64
import pandas as pd
from reportlab.lib.pagesizes import letter
from reportlab.pdfgen import canvas
import os
import logging
from datetime import datetime

# Configuration
app = Flask(__name__)
app.config['SECRET_KEY'] = os.environ.get('SECRET_KEY', 'votre-cle-secrete-complexe-a-changer')
app.config['SQLALCHEMY_DATABASE_URI'] = os.environ.get('DATABASE_URL', 'sqlite:///grades.db')
app.config['SQLALCHEMY_TRACK_MODIFICATIONS'] = False
app.config['MAX_CONTENT_LENGTH'] = 16 * 1024 * 1024  # Limite la taille des requêtes à 16MB

# Configuration des logs
logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

# Chemin vers le dossier static
app.static_folder = 'static'

db = SQLAlchemy(app)

# Filtre personnalisé pour calculer la moyenne
@app.template_filter('avg')
def avg_filter(lst):
    if not lst:
        return None
    return sum(lst) / len(lst)

# Models 
class Student(db.Model):
    id = db.Column(db.Integer, primary_key=True)
    name = db.Column(db.String(100), nullable=False)
    average = db.Column(db.Float, nullable=True)
    grades = db.relationship('Grade', backref='student', lazy=True, cascade="all, delete-orphan")

    def calculate_average(self):
        if not self.grades:
            return None
        return sum(grade.value for grade in self.grades) / len(self.grades)

class Subject(db.Model):
    id = db.Column(db.Integer, primary_key=True)
    name = db.Column(db.String(100), nullable=False)
    grades = db.relationship('Grade', backref='subject', lazy=True, cascade="all, delete-orphan")

class Grade(db.Model):
    id = db.Column(db.Integer, primary_key=True)
    value = db.Column(db.Float, nullable=False)
    student_id = db.Column(db.Integer, db.ForeignKey('student.id'), nullable=False)
    subject_id = db.Column(db.Integer, db.ForeignKey('subject.id'), nullable=False)

# Helper function to generate plot 
def generate_plot():
    students = Student.query.all()
    grades = Grade.query.all()

    student_names = [student.name for student in students]
    averages = []
    for student in students:
        student_grades = [grade.value for grade in grades if grade.student_id == student.id]
        if student_grades:
            averages.append(sum(student_grades) / len(student_grades))
        else:
            averages.append(0)

    plt.figure(figsize=(10, 6))
    plt.bar(student_names, averages, color='skyblue')
    plt.xlabel('Students')
    plt.ylabel('Average Grade')
    plt.title('Average Grades per Student')
    plt.xticks(rotation=45)
    plt.tight_layout()

    buffer = BytesIO()
    plt.savefig(buffer, format='png')
    buffer.seek(0)
    plot_data = base64.b64encode(buffer.getvalue()).decode('utf-8')
    plt.close()

    return plot_data

# Routes 
@app.route('/')
def index():
    students = Student.query.all()
    subjects = Subject.query.all()
    return render_template('index.html', students=students, subjects=subjects)

@app.route('/add_student', methods=['POST'])
def add_student():
    name = request.form.get('name')
    if name:
        student = Student(name=name)
        db.session.add(student)
        db.session.commit()
        flash(f'Student {name} added successfully!', 'success')
    else:
        flash('Student name is required!', 'error')
    return redirect(url_for('index'))

@app.route('/add_subject', methods=['POST'])
def add_subject():
    try:
        name = request.form.get('name')
        if name:
            # Vérifier si la matière existe déjà
            existing_subject = Subject.query.filter_by(name=name).first()
            if existing_subject:
                flash(f'La matière {name} existe déjà!', 'error')
            else:
                subject = Subject(name=name)
                db.session.add(subject)
                db.session.commit()
                flash(f'Matière {name} ajoutée avec succès!', 'success')
        else:
            flash('Le nom de la matière est requis!', 'error')
    except Exception as e:
        db.session.rollback()
        flash(f'Erreur lors de l\'ajout de la matière: {str(e)}', 'error')
        logger.error(f'Erreur lors de l\'ajout de la matière: {str(e)}')
    return redirect(url_for('index'))

@app.route('/add_grade', methods=['POST'])
def add_grade():
    try:
        student_id = request.form.get('student')  # Changé de student_id à student
        subject_id = request.form.get('subject')  # Changé de subject_id à subject
        grade_value = request.form.get('grade')

        if not all([student_id, subject_id, grade_value]):
            flash('Tous les champs sont requis!', 'error')
            return redirect(url_for('index'))

        grade_value = float(grade_value)
        if not 0 <= grade_value <= 20:
            flash('La note doit être comprise entre 0 et 20!', 'error')
            return redirect(url_for('index'))

        grade = Grade(value=grade_value, student_id=student_id, subject_id=subject_id)
        db.session.add(grade)
        
        # Calculer et mettre à jour la moyenne de l'élève
        student = Student.query.get(student_id)
        if student:
            student.average = student.calculate_average()
        
        db.session.commit()
        flash('Note ajoutée avec succès!', 'success')

    except ValueError:
        flash('La note doit être un nombre valide!', 'error')
    except Exception as e:
        logger.error(f"Erreur lors de l'ajout de la note: {str(e)}")
        flash('Une erreur est survenue lors de l\'ajout de la note.', 'error')
        db.session.rollback()

    return redirect(url_for('index'))

@app.route('/delete_student', methods=['POST'])
def delete_student():
    try:
        student_id = request.form.get('student_id')
        if not student_id:
            flash('ID de l\'élève manquant!', 'error')
            return redirect(url_for('index'))

        student = Student.query.get(student_id)
        if student:
            name = student.name
            db.session.delete(student)
            db.session.commit()
            flash(f'L\'élève {name} a été supprimé avec succès!', 'success')
            logger.info(f'Élève supprimé: {name}')
        else:
            flash('Élève non trouvé!', 'error')
            logger.warning(f'Tentative de suppression d\'un élève inexistant (ID: {student_id})')
    except Exception as e:
        db.session.rollback()
        flash('Une erreur est survenue lors de la suppression de l\'élève.', 'error')
        logger.error(f'Erreur lors de la suppression de l\'élève: {str(e)}')
    return redirect(url_for('index'))

@app.route('/delete_subject', methods=['POST'])
def delete_subject():
    try:
        subject_id = request.form.get('subject_id')
        if not subject_id:
            flash('ID de la matière manquant!', 'error')
            return redirect(url_for('index'))

        subject = Subject.query.get(subject_id)
        if subject:
            name = subject.name
            db.session.delete(subject)
            db.session.commit()
            flash(f'La matière {name} a été supprimée avec succès!', 'success')
            logger.info(f'Matière supprimée: {name}')
        else:
            flash('Matière non trouvée!', 'error')
            logger.warning(f'Tentative de suppression d\'une matière inexistante (ID: {subject_id})')
    except Exception as e:
        db.session.rollback()
        flash('Une erreur est survenue lors de la suppression de la matière.', 'error')
        logger.error(f'Erreur lors de la suppression de la matière: {str(e)}')
    return redirect(url_for('index'))

@app.route('/results')
def results():
    students = Student.query.all()
    subjects = Subject.query.all()
    grades = Grade.query.all()
    
    # Calculer les statistiques
    class_stats = {
        'best_student': {'name': None, 'average': 0},
        'worst_student': {'name': None, 'average': 20},
        'class_average': 0,
        'total_grades': 0
    }
    
    # Calculer les moyennes pour chaque élève
    student_averages = {}
    for student in students:
        # Calculer la moyenne par matière
        subject_grades = {}
        total_grade = 0
        total_subjects = 0
        
        for subject in subjects:
            student_subject_grades = [
                grade.value 
                for grade in grades 
                if grade.student_id == student.id and grade.subject_id == subject.id
            ]
            if student_subject_grades:
                subject_grades[subject.id] = sum(student_subject_grades) / len(student_subject_grades)
                total_grade += subject_grades[subject.id]
                total_subjects += 1
        
        # Calculer la moyenne générale de l'élève
        if total_subjects > 0:
            avg = total_grade / total_subjects
            student_averages[student.id] = {
                'average': avg,
                'subject_grades': subject_grades
            }
            
            # Mettre à jour les statistiques
            if avg > class_stats['best_student']['average']:
                class_stats['best_student'] = {'name': student.name, 'average': avg}
            if avg < class_stats['worst_student']['average'] and avg > 0:
                class_stats['worst_student'] = {'name': student.name, 'average': avg}
            
            class_stats['total_grades'] += total_subjects
            class_stats['class_average'] += total_grade
    
    # Calculer la moyenne de la classe
    if class_stats['total_grades'] > 0:
        class_stats['class_average'] = class_stats['class_average'] / class_stats['total_grades']
    
    # Si aucun élève n'a de note, réinitialiser worst_student
    if class_stats['worst_student']['average'] == 20:
        class_stats['worst_student']['name'] = None
        class_stats['worst_student']['average'] = 0
    
    plot_data = generate_plot()
    return render_template('results.html', 
                         students=students, 
                         subjects=subjects, 
                         grades=grades, 
                         plot_data=plot_data,
                         student_averages=student_averages,
                         class_stats=class_stats)

@app.route('/download_excel')
def download_excel():
    try:
        students = Student.query.all()
        subjects = Subject.query.all()
        
        # Créer un DataFrame avec les notes et moyennes
        data = []
        for student in students:
            student_data = {'Élève': student.name}
            for subject in subjects:
                grade = Grade.query.filter_by(student_id=student.id, subject_id=subject.id).first()
                student_data[subject.name] = grade.value if grade else 'N/A'
            student_data['Moyenne'] = student.average if student.average is not None else 'N/A'
            data.append(student_data)
        
        df = pd.DataFrame(data)
        
        # Créer le fichier Excel
        output = BytesIO()
        with pd.ExcelWriter(output, engine='openpyxl') as writer:
            df.to_excel(writer, index=False, sheet_name='Notes')
            worksheet = writer.sheets['Notes']
            
            # Ajuster la largeur des colonnes
            for idx, col in enumerate(df.columns):
                max_length = max(df[col].astype(str).apply(len).max(), len(col)) + 2
                worksheet.column_dimensions[chr(65 + idx)].width = max_length
        
        output.seek(0)
        return send_file(
            output,
            mimetype='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            as_attachment=True,
            download_name=f'notes_eleves_{datetime.now().strftime("%Y%m%d_%H%M%S")}.xlsx'
        )
    
    except Exception as e:
        logger.error(f"Erreur lors de la génération du fichier Excel: {str(e)}")
        flash('Une erreur est survenue lors de la génération du fichier Excel.', 'error')
        return redirect(url_for('results'))

@app.route('/download_pdf')
def download_pdf():
    try:
        buffer = BytesIO()
        p = canvas.Canvas(buffer, pagesize=letter)
        width, height = letter
        
        # Configuration du PDF
        p.setFont("Helvetica-Bold", 16)
        p.drawString(50, height - 50, "Relevé de notes des élèves")
        p.setFont("Helvetica", 12)
        
        y = height - 100
        students = Student.query.all()
        subjects = Subject.query.all()
        
        for student in students:
            if y < 100:  # Nouvelle page si pas assez d'espace
                p.showPage()
                p.setFont("Helvetica", 12)
                y = height - 50
            
            p.setFont("Helvetica-Bold", 12)
            p.drawString(50, y, f"Élève: {student.name}")
            y -= 20
            
            p.setFont("Helvetica", 10)
            for subject in subjects:
                grade = Grade.query.filter_by(student_id=student.id, subject_id=subject.id).first()
                grade_value = f"{grade.value}/20" if grade else "N/A"
                p.drawString(70, y, f"{subject.name}: {grade_value}")
                y -= 15
            
            # Ajouter la moyenne
            p.setFont("Helvetica-Bold", 10)
            average = f"{student.average:.2f}/20" if student.average is not None else "N/A"
            p.drawString(70, y, f"Moyenne: {average}")
            y -= 30
        
        p.save()
        buffer.seek(0)
        return send_file(
            buffer,
            mimetype='application/pdf',
            as_attachment=True,
            download_name=f'releve_notes_{datetime.now().strftime("%Y%m%d_%H%M%S")}.pdf'
        )
    
    except Exception as e:
        logger.error(f"Erreur lors de la génération du PDF: {str(e)}")
        flash('Une erreur est survenue lors de la génération du PDF.', 'error')
        return redirect(url_for('results'))

@app.route('/filter_grades', methods=['POST'])
def filter_grades():
    try:
        grades = Grade.query.all()
        return jsonify([{
            'student': g.student.name,
            'subject': g.subject.name,
            'value': g.value
        } for g in grades])
    except Exception as e:
        return jsonify({'error': str(e)}), 400

if __name__ == '__main__':
    with app.app_context():
        try:
            # Supprimer et recréer la base de données
            db.drop_all()  # Supprime toutes les tables
            db.create_all()  # Recrée toutes les tables avec la nouvelle structure
            logger.info("Base de données initialisée avec succès!")
        except Exception as e:
            logger.error(f"Erreur lors de l'initialisation de la base de données: {e}")
            print(f"Erreur: {e}")
            exit(1)
    app.run(debug=True)