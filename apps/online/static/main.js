// Thème clair / sombre
function toggleDarkMode() {
    document.body.classList.toggle('dark-mode');
    try {
        localStorage.setItem('darkMode', document.body.classList.contains('dark-mode'));
    } catch (error) {
        // Stockage local indisponible : le thème reste appliqué pour la page.
    }
}

function initDarkMode() {
    try {
        if (localStorage.getItem('darkMode') === 'true') {
            document.body.classList.add('dark-mode');
        }
    } catch (error) {
        // Stockage local indisponible : thème par défaut.
    }
    const toggle = document.getElementById('darkModeToggle');
    if (toggle) toggle.addEventListener('click', toggleDarkMode);
}

function initAutoHideAlerts() {
    document.querySelectorAll('.alert').forEach((alert) => {
        setTimeout(() => {
            alert.classList.add('is-hidden');
            setTimeout(() => { alert.hidden = true; }, 400);
        }, 5000);
    });
}

function initConfirmForms() {
    document.querySelectorAll('form[data-confirm]').forEach((form) => {
        form.addEventListener('submit', (event) => {
            if (!window.confirm(form.getAttribute('data-confirm') || 'Confirmer ?')) {
                event.preventDefault();
            }
        });
    });
}

function initAutoSubmit() {
    document.querySelectorAll('[data-autosubmit]').forEach((element) => {
        element.addEventListener('change', () => {
            const form = element.form;
            if (!form) return;
            if (typeof form.requestSubmit === 'function') form.requestSubmit();
            else form.submit();
        });
    });
}

function initGradeScale() {
    const subjectSelect = document.getElementById('subject');
    const gradeInput = document.getElementById('grade');
    const gradeLabel = document.getElementById('gradeLabel');
    if (!subjectSelect || !gradeInput || !gradeLabel) return;

    function syncScale() {
        const option = subjectSelect.options[subjectSelect.selectedIndex];
        const scale = option ? (option.getAttribute('data-scale') || '20') : '20';
        gradeInput.max = scale;
        gradeLabel.textContent = 'Note /' + scale;
        if (parseFloat(gradeInput.value) > parseFloat(scale)) {
            gradeInput.value = '';
        }
    }

    subjectSelect.addEventListener('change', syncScale);
    syncScale();
}

function initResultsFilters() {
    const searchInput = document.getElementById('student-search');
    const gradeFilter = document.getElementById('grade-filter');
    const rows = Array.from(document.querySelectorAll('#grades-table tbody tr'));
    if (!rows.length) return;

    function applyFilters() {
        const term = (searchInput ? searchInput.value : '').toLowerCase();
        const filter = gradeFilter ? gradeFilter.value : 'all';

        rows.forEach((row) => {
            const nameCell = row.querySelector('.student-name');
            const averageCell = row.querySelector('[data-average]');
            if (!nameCell || !averageCell) return;

            const name = nameCell.textContent.toLowerCase();
            const average = parseFloat(averageCell.dataset.average);
            let visible = name.includes(term);

            if (visible && filter !== 'all') {
                if (Number.isNaN(average)) {
                    visible = false;
                } else if (filter === 'above8') {
                    visible = average >= 8;
                } else if (filter === 'between5and8') {
                    visible = average >= 5 && average < 8;
                } else if (filter === 'below5') {
                    visible = average < 5;
                }
            }

            row.hidden = !visible;
        });
    }

    if (searchInput) searchInput.addEventListener('input', applyFilters);
    if (gradeFilter) gradeFilter.addEventListener('change', applyFilters);
}

document.addEventListener('DOMContentLoaded', () => {
    initDarkMode();
    initAutoHideAlerts();
    initConfirmForms();
    initAutoSubmit();
    initGradeScale();
    initResultsFilters();
});

// Notification légère (utilisée par les pages qui en ont besoin)
function showNotification(message, type = 'info') {
    const notification = document.createElement('div');
    notification.className = `notification ${type}`;
    notification.textContent = message;
    document.body.appendChild(notification);
    setTimeout(() => notification.remove(), 5000);
}
