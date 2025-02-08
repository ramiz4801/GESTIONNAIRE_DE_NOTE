// Gestion du mode sombre/clair
function toggleDarkMode() {
    document.body.classList.toggle('dark-mode');
    const isDarkMode = document.body.classList.contains('dark-mode');
    localStorage.setItem('darkMode', isDarkMode);
}

// Charger la préférence de thème
document.addEventListener('DOMContentLoaded', () => {
    const isDarkMode = localStorage.getItem('darkMode') === 'true';
    if (isDarkMode) {
        document.body.classList.add('dark-mode');
    }

    // Recherche d'élèves
    const searchInput = document.getElementById('student-search');
    if (searchInput) {
        searchInput.addEventListener('input', (e) => {
            const searchTerm = e.target.value.toLowerCase();
            const rows = document.querySelectorAll('.results-table tbody tr');
            
            rows.forEach(row => {
                const studentName = row.querySelector('td:first-child').textContent.toLowerCase();
                row.style.display = studentName.includes(searchTerm) ? '' : 'none';
            });
        });
    }

    // Filtrage des notes
    const gradeFilter = document.getElementById('grade-filter');
    if (gradeFilter) {
        gradeFilter.addEventListener('change', () => {
            const selectedFilter = gradeFilter.value;
            const rows = document.querySelectorAll('.results-table tbody tr');
            
            rows.forEach(row => {
                const average = parseFloat(row.querySelector('td:last-child').textContent);
                if (isNaN(average)) return;

                switch(selectedFilter) {
                    case 'all':
                        row.style.display = '';
                        break;
                    case 'above15':
                        row.style.display = average >= 15 ? '' : 'none';
                        break;
                    case 'between10and15':
                        row.style.display = average >= 10 && average < 15 ? '' : 'none';
                        break;
                    case 'below10':
                        row.style.display = average < 10 ? '' : 'none';
                        break;
                }
            });
        });
    }

    // Animation des cartes de statistiques
    const statCards = document.querySelectorAll('.stat-card');
    statCards.forEach(card => {
        card.addEventListener('mouseenter', () => {
            card.classList.add('stat-card-hover');
        });
        card.addEventListener('mouseleave', () => {
            card.classList.remove('stat-card-hover');
        });
    });
});

// Fonction pour mettre à jour les statistiques en temps réel
function updateStats() {
    const rows = document.querySelectorAll('.results-table tbody tr');
    let totalAverage = 0;
    let count = 0;
    let bestStudent = { name: '', average: 0 };
    let worstStudent = { name: '', average: 20 };

    rows.forEach(row => {
        const studentName = row.querySelector('td:first-child').textContent;
        const average = parseFloat(row.querySelector('td:last-child').textContent);
        if (!isNaN(average)) {
            totalAverage += average;
            count++;

            if (average > bestStudent.average) {
                bestStudent = { name: studentName, average: average };
            }
            if (average < worstStudent.average) {
                worstStudent = { name: studentName, average: average };
            }
        }
    });

    const classAverage = count > 0 ? (totalAverage / count).toFixed(2) : '-';
    
    // Mettre à jour l'affichage des statistiques
    document.getElementById('best-student').textContent = `${bestStudent.name} (${bestStudent.average.toFixed(2)})`;
    document.getElementById('worst-student').textContent = `${worstStudent.name} (${worstStudent.average.toFixed(2)})`;
    document.getElementById('class-average').textContent = classAverage;
}

// Fonction pour filtrer les notes par date
function filterByDate() {
    const startDate = document.getElementById('start-date').value;
    const endDate = document.getElementById('end-date').value;

    fetch('/filter_grades', {
        method: 'POST',
        headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: `start_date=${startDate}&end_date=${endDate}`
    })
    .then(response => response.json())
    .then(data => {
        if (data.error) {
            showNotification(data.error, 'error');
        } else {
            updateGradesTable(data);
        }
    })
    .catch(error => {
        showNotification('Erreur lors du filtrage des notes', 'error');
    });
}

// Fonction pour mettre à jour le tableau des notes
function updateGradesTable(grades) {
    const tbody = document.querySelector('.results-table tbody');
    tbody.innerHTML = '';

    const students = {};
    grades.forEach(grade => {
        if (!students[grade.student]) {
            students[grade.student] = {
                grades: [],
                comments: []
            };
        }
        students[grade.student].grades.push(grade);
        if (grade.comment) {
            students[grade.student].comments.push({
                subject: grade.subject,
                comment: grade.comment,
                date: grade.date
            });
        }
    });

    Object.entries(students).forEach(([student, data]) => {
        const row = document.createElement('tr');
        row.innerHTML = generateStudentRow(student, data);
        tbody.appendChild(row);
    });
}

// Fonction pour afficher les commentaires
function showComments(studentName, comments) {
    const modal = document.createElement('div');
    modal.className = 'modal';
    modal.innerHTML = `
        <div class="modal-content">
            <h3>Commentaires pour ${studentName}</h3>
            <div class="comments-list">
                ${comments.map(comment => `
                    <div class="comment">
                        <strong>${comment.subject}</strong> (${comment.date})
                        <p>${comment.comment}</p>
                    </div>
                `).join('')}
            </div>
            <button onclick="this.parentElement.parentElement.remove()" class="btn">Fermer</button>
        </div>
    `;
    document.body.appendChild(modal);
}

// Fonction pour afficher les notifications
function showNotification(message, type = 'info') {
    const notification = document.createElement('div');
    notification.className = `notification ${type}`;
    notification.innerHTML = `
        <i class="fas fa-${type === 'success' ? 'check-circle' : type === 'error' ? 'exclamation-circle' : 'info-circle'}"></i>
        ${message}
    `;
    document.body.appendChild(notification);
    setTimeout(() => {
        notification.remove();
    }, 5000);
}
