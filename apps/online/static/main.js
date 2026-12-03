// Thème clair / sombre
function toggleDarkMode() {
    document.body.classList.toggle('dark-mode');
    localStorage.setItem('darkMode', document.body.classList.contains('dark-mode'));
}

document.addEventListener('DOMContentLoaded', () => {
    if (localStorage.getItem('darkMode') === 'true') {
        document.body.classList.add('dark-mode');
    }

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
});

// Notification légère (utilisée par les pages qui en ont besoin)
function showNotification(message, type = 'info') {
    const notification = document.createElement('div');
    notification.className = `notification ${type}`;
    notification.textContent = message;
    document.body.appendChild(notification);
    setTimeout(() => notification.remove(), 5000);
}
