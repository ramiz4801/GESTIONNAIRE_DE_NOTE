import { openDB, getAllData, addStudent, addSubject, addGrade, deleteStudent, deleteSubject, clearAll, replaceAll } from './db.js';

let db;
let state = { students: [], subjects: [], grades: [] };
let deferredPrompt = null;

const $ = (id) => document.getElementById(id);
const msg = (text, type = '') => { const el = $('msg'); el.textContent = text; el.className = `msg ${type}`; };

function compute(state) {
  const byId = Object.fromEntries(state.students.map(s => [s.id, s]));
  const studentStats = {};
  for (const s of state.students) {
    let total = 0, denom = 0;
    const perSubject = {};
    for (const sub of state.subjects) {
      const gs = state.grades.filter(g => g.student_id === s.id && g.subject_id === sub.id).map(g => Number(g.value));
      if (gs.length) {
        const avg = gs.reduce((a,b)=>a+b,0)/gs.length;
        perSubject[sub.id] = avg;
        const coef = Number(sub.coefficient || 1);
        total += avg * coef;
        denom += coef;
      }
    }
    studentStats[s.id] = { average: denom ? total/denom : null, perSubject };
  }
  const avgs = state.students.map(s => ({ s, avg: studentStats[s.id].average })).filter(x => x.avg !== null);
  const classAvg = avgs.length ? avgs.reduce((a,x)=>a+x.avg,0)/avgs.length : null;
  const best = avgs.length ? avgs.reduce((a,b)=>a.avg>=b.avg?a:b) : null;
  const worst = avgs.length ? avgs.reduce((a,b)=>a.avg<=b.avg?a:b) : null;
  return { studentStats, classAvg, best, worst };
}

function render() {
  const q = $('search').value.trim().toLowerCase();
  const { studentStats, classAvg, best, worst } = compute(state);

  // selects
  $('gradeStudent').innerHTML = '<option value="">Élève</option>' + state.students.map(s => `<option value="${s.id}">${esc(s.name)}</option>`).join('');
  $('gradeSubject').innerHTML = '<option value="">Matière</option>' + state.subjects.map(s => `<option value="${s.id}">${esc(s.name)} (coef ${s.coefficient ?? 1})</option>`).join('');

  // lists
  $('studentsList').innerHTML = state.students.map(s => `<li><span>${esc(s.name)}</span><button class="icon-btn" data-del-student="${s.id}" title="Supprimer">✕</button></li>`).join('') || '<li class="muted">Aucun élève</li>';
  $('subjectsList').innerHTML = state.subjects.map(s => `<li><span>${esc(s.name)} <span class="meta">(coef ${s.coefficient ?? 1})</span></span><button class="icon-btn" data-del-subject="${s.id}" title="Supprimer">✕</button></li>`).join('') || '<li class="muted">Aucune matière</li>';

  // table head
  const head = ['<th>Élève</th>', ...state.subjects.map(s => `<th class="num">${esc(s.name)}</th>`), '<th class="num">Moyenne</th>'];
  $('theadRow').innerHTML = head.join('');
  const filtered = state.students.filter(s => s.name.toLowerCase().includes(q));
  $('tbody').innerHTML = filtered.map(s => {
    const st = studentStats[s.id];
    const cells = state.subjects.map(sub => {
      const v = st.perSubject[sub.id];
      return `<td class="num">${v != null ? v.toFixed(2) : '-'}</td>`;
    }).join('');
    return `<tr><td>${esc(s.name)}</td>${cells}<td class="num"><strong>${st.average != null ? st.average.toFixed(2) : '-'}</strong></td></tr>`;
  }).join('') || `<tr><td colspan="${2 + state.subjects.length}" class="muted">Aucune donnée</td></tr>`;

  $('statClass').textContent = classAvg != null ? classAvg.toFixed(2) : '-';
  $('statBest').textContent = best ? `${best.s.name} (${best.avg.toFixed(2)})` : '-';
  $('statWorst').textContent = worst ? `${worst.s.name} (${worst.avg.toFixed(2)})` : '-';
}

function esc(s=''){ return String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }

async function refresh() { state = await getAllData(db); render(); }

function download(filename, text) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], {type:'application/json'}));
  a.download = filename;
  a.click();
  URL.revokeObjectURL(a.href);
}

async function onExport() {
  const payload = {
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    data: {
      students: state.students.map(({id,name})=>({id,name})),
      subjects: state.subjects.map(({id,name,coefficient})=>({id,name,coefficient: coefficient ?? 1})),
      grades: state.grades.map(({id,student_id,subject_id,value,created_at})=>({id,student_id,subject_id,value,created_at})),
    }
  };
  download(`notes-offline-${new Date().toISOString().slice(0,19).replace(/[:T]/g,'-')}.json`, JSON.stringify(payload, null, 2));
  msg('Export JSON généré.', 'ok');
}

async function onImport(file) {
  const text = await file.text();
  const payload = JSON.parse(text);
  if (payload.schemaVersion !== 1 || !payload.data) throw new Error('schemaVersion invalide ou data manquante');
  const d = payload.data;
  if (!Array.isArray(d.students) || !Array.isArray(d.subjects) || !Array.isArray(d.grades)) throw new Error('Format invalide');
  await replaceAll(db, d);
  await refresh();
  msg('Import terminé.', 'ok');
}

async function seed() {
  if (state.students.length || state.subjects.length || state.grades.length) { msg('Réinitialisez avant d\'injecter la démo.', 'err'); return; }
  await addStudent(db, 'Alice'); await addStudent(db, 'Brahim'); await addStudent(db, 'Chloé');
  await addSubject(db, 'Maths', 2); await addSubject(db, 'Français', 1); await addSubject(db, 'Histoire', 1);
  await refresh();
  const [alice, brahim, chloe] = state.students;
  const [math, fr, hist] = state.subjects;
  for (const [s,sub,v] of [[alice,math,15],[alice,fr,14],[alice,hist,13],[brahim,math,9],[brahim,fr,11],[brahim,hist,10],[chloe,math,17],[chloe,fr,16],[chloe,hist,18]]) {
    await addGrade(db, {student_id:s.id, subject_id:sub.id, value:v});
  }
  await refresh();
  msg('Données démo ajoutées.', 'ok');
}

function bind() {
  $('studentForm').addEventListener('submit', async e => { e.preventDefault(); const name=$('studentName').value.trim(); if(!name) return; await addStudent(db,name); $('studentName').value=''; await refresh(); });
  $('subjectForm').addEventListener('submit', async e => { e.preventDefault(); const name=$('subjectName').value.trim(); const coef=parseFloat($('subjectCoef').value||'1'); if(!name) return; await addSubject(db,name,coef); $('subjectName').value=''; $('subjectCoef').value='1'; await refresh(); });
  $('gradeForm').addEventListener('submit', async e => { e.preventDefault(); const student_id=$('gradeStudent').value, subject_id=$('gradeSubject').value, value=parseFloat($('gradeValue').value); if(!student_id||!subject_id||Number.isNaN(value)) return; if(value<0||value>20){msg('Note entre 0 et 20.','err');return;} await addGrade(db,{student_id,subject_id,value}); $('gradeValue').value=''; await refresh(); msg('Note enregistrée.', 'ok'); });
  $('search').addEventListener('input', render);
  document.body.addEventListener('click', async e => {
    const ds = e.target.getAttribute('data-del-student');
    const dsub = e.target.getAttribute('data-del-subject');
    if (ds && confirm('Supprimer cet élève et ses notes ?')) { await deleteStudent(db, ds); await refresh(); }
    if (dsub && confirm('Supprimer cette matière et ses notes ?')) { await deleteSubject(db, dsub); await refresh(); }
  });
  $('exportBtn').addEventListener('click', onExport);
  $('importFile').addEventListener('change', async e => { const f=e.target.files[0]; if(!f) return; try{await onImport(f);}catch(err){msg('Import échoué: '+err.message,'err');} e.target.value=''; });
  $('resetBtn').addEventListener('click', async ()=>{ if(confirm('Supprimer toutes les données locales ?')){ await clearAll(db); await refresh(); msg('Données locales effacées.','ok'); } });
  $('seedBtn').addEventListener('click', seed);

  window.addEventListener('online', updateNet); window.addEventListener('offline', updateNet); updateNet();
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferredPrompt = e; $('installBtn').hidden = false; });
  $('installBtn').addEventListener('click', async () => { if(!deferredPrompt) return; deferredPrompt.prompt(); await deferredPrompt.userChoice; deferredPrompt=null; $('installBtn').hidden=true; });
}

function updateNet(){ const on=navigator.onLine; const el=$('netStatus'); el.textContent=on?'En ligne':'Hors ligne'; el.className='pill'+(on?' online':''); }

async function registerSW(){
  if ('serviceWorker' in navigator) {
    try { await navigator.serviceWorker.register('./sw.js'); } catch (e) { console.warn('SW registration failed', e); }
  }
}

(async function init(){
  db = await openDB();
  bind();
  await refresh();
  await registerSW();
})();
