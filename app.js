/*
 ======================================================================
  EVENT EQUIPMENT MANAGER  -  app.js  (all of the app's logic)
 ======================================================================
  HOW THE APP WORKS (the short version)
  - index.html is the page, style.css is the look, app.js is the brain.
  - Supabase gives us the database (tables) and the login system.
  - The data lives in ONE object called S. When something changes we
    call refresh() to reload S from the database, then render() draws
    the current page (V) into <div id="view"> using HTML strings.
  - There are two kinds of users: ADMIN and STUDENT. Each one has its
    own menu and its own pages (see the ADMIN / STUDENT parts below).
  - Buttons in the generated HTML call functions like onclick="eqForm(3)".
    Those functions are written as  window.eqForm = ...  so the HTML can
    find them.

  ORDER OF THIS FILE
   1. Setup + small helper functions
   2. Login / sign up
   3. Loading data (refresh)
   4. UI helpers (menu, table, pop-up form, filters)
   5. ADMIN pages: dashboard, equipment, reservations, borrowing,
      returns, history, reports
   6. STUDENT pages: dashboard, borrow form, reservation form,
      view equipment, event places, history
 ======================================================================
*/
// ====== CONFIG: paste your Supabase project values (Settings > API) ======
const SUPABASE_URL = '';
const SUPABASE_KEY = '';
// `sb` is our connection to Supabase (database + login). Every sb.from('table') call talks to the database.
const sb = supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

// ---------- small helper functions ----------
// $('#id') is a shortcut for document.querySelector('#id').
const $ = s => document.querySelector(s);
// esc() makes text safe before we put it inside HTML (so a name like <b> cannot break or hack the page).
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// Date helpers. Dates are built by hand so they use the LOCAL timezone (toISOString would use UTC).
const pad = n => String(n).padStart(2, '0');
const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;   // local date (hindi UTC)
const today = () => ymd(new Date());
const tomorrow = () => { const d = new Date(); d.setDate(d.getDate() + 1); return ymd(d); };
const nowStr = () => { const d = new Date(); return `${ymd(d)} ${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const hm = t => String(t ?? '').slice(0, 5);                                           // '08:00:00' -> '08:00'
// range(r) shows the time of a record as '08:00 – 09:00', or '—' if it has no time.
const range = r => (r.time_in || r.time_out) ? `${hm(r.time_in) || '—'} – ${hm(r.time_out) || '—'}` : '—';
// ---------- app state (the data the screen is drawn from) ----------
// S = all loaded data: cats (categories), eq (equipment), res (borrow requests), bor (borrowings),
//     places (event places), pres (event place reservations).
// V = the page we are on (e.g. 'dashboard').  Q = the text typed in the search bar.
let S = { role: 'admin', cats: [], eq: [], res: [], bor: [], places: [], pres: [] }, V = 'dashboard', Q = '';
// R = settings of the Reports page (which report, and its date range).
let R = { type: 'equipment', from: '', to: '' };
// CAT = the category chosen in the Equipment page dropdown.
let CAT = ''; // napiling category id ('' = All)
// true when the logged-in user is an admin (students get a different menu and different pages).
const isAdmin = () => S.role === 'admin';

// ---------- role chooser (Admin / Student) ----------
// CHOICE = the button clicked on the first screen ('admin' or 'student').
// After login we compare it with the real role from the database.
let CHOICE = 'student';
// Clears every field of the login form so credentials never carry over when switching Admin <-> Student.
const resetForm = () => { $('#loginForm').reset();['email', 'password', 'password2', 'fullName', 'course'].forEach(i => $('#' + i).value = ''); };
// Admin / Student buttons: remember the choice, then show the login form.
document.querySelectorAll('#rolePick button').forEach(b => b.onclick = () => {
  CHOICE = b.dataset.r;
  resetForm();
  $('#roleLabel').textContent = 'Sign in as ' + (CHOICE === 'admin' ? 'Admin' : 'Student');
  $('#rolePick').style.display = 'none';
  $('#loginForm').style.display = '';
  $('#toggleMode').hidden = CHOICE !== 'student';   // self-signup is for students only
  setMode(false);
});
// Back button: go back to the Admin / Student chooser.
$('#backBtn').onclick = () => {
  resetForm();
  $('#loginForm').style.display = 'none';
  $('#rolePick').style.display = '';
  $('#loginErr').textContent = '';
  setMode(false);
};

// ---------- sign in <-> create account (students only) ----------
const EMAIL_DOMAIN = 'students.eventequip.app';   // student numbers are stored as <number>@this-domain (Supabase Auth needs an email)
// cleanNo: ' 2024-00643-LQ-0 ' -> '2024-00643-lq-0' (lowercase, no spaces).
const cleanNo = s => s.trim().toLowerCase().replace(/\s+/g, '');
// loginEmail: Supabase logins need an email, so a student number is turned into
// '<number>@students.eventequip.app'. If the person typed a real email (it has '@'), we use it as it is.
const loginEmail = v => { v = v.trim(); return CHOICE === 'student' && !v.includes('@') ? `${cleanNo(v)}@${EMAIL_DOMAIN}` : v; };
// SIGNUP is true while the form is in 'Create account' mode (students only).
let SIGNUP = false;
// setMode(true/false) switches the form between 'Sign in' and 'Create account':
// it shows or hides the extra fields and changes the labels and the button text.
function setMode(on) {
  SIGNUP = on && CHOICE === 'student';
  $('#nameRow').hidden = $('#pw2Row').hidden = $('#courseRow').hidden = !SIGNUP;
  $('#fullName').required = $('#password2').required = $('#course').required = SIGNUP;
  $('#roleLabel').textContent = (SIGNUP ? 'Create Student account' : 'Sign in as ' + (CHOICE === 'admin' ? 'Admin' : 'Student'));
  $('#submitBtn').textContent = SIGNUP ? 'Create account' : 'Sign in';
  $('#toggleMode').textContent = SIGNUP ? 'Already have an account? Sign in' : 'No account yet? Create one';
  $('#password').autocomplete = SIGNUP ? 'new-password' : 'current-password';
  $('#idLabel').textContent = CHOICE === 'student' ? 'Student number' : 'Email';
  $('#email').inputMode = CHOICE === 'student' ? 'numeric' : 'email';
  $('#loginErr').textContent = '';
}
$('#toggleMode').onclick = () => setMode(!SIGNUP);

// toast(message) shows a small message at the bottom-right for 3.5 seconds.
function toast(m) { const t = $('#toast'); t.textContent = m; t.style.display = 'block'; setTimeout(() => t.style.display = 'none', 3500); }
// run(query) waits for a Supabase query and throws the error if there is one,
// so we can use try/catch everywhere.
async function run(p) { const { data, error } = await p; if (error) throw error; return data; }

// ---------- derived data ----------
// Small functions that calculate values from S (so we never store the same thing twice).
const eqName = id => S.eq.find(e => e.id === id)?.name || '—';
const catName = id => S.cats.find(c => c.id === id)?.name || 'Uncategorized';
// out(id) = how many of this equipment are borrowed right now (not yet returned).
const out = id => S.bor.filter(b => b.equipment_id === id && b.status === 'borrowed').reduce((a, b) => a + b.quantity, 0);
// avail(e) = how many can still be borrowed = total - damaged - currently borrowed.
const avail = e => e.quantity - e.damaged - out(e.id);
// Status of an equipment: Available, Borrowed (all are lent out) or Damaged (nothing usable).
const eqStatus = e => avail(e) > 0 ? 'Available' : out(e.id) > 0 ? 'Borrowed' : 'Damaged';
// Overdue = lumampas na sa date + time out at hindi pa naibabalik
const borStatus = b => b.status === 'returned' ? 'Returned' : `${b.expected_return} ${hm(b.time_out) || '23:59'}` < nowStr() ? 'Overdue' : 'Borrowed';
// tag(text) makes the colored status pill. The CSS class has the same name as the status.
const tag = s => `<span class="tag ${esc(s)}">${esc(s)}</span>`;
// match(text) = does the text contain what is typed in the search bar? (ignores upper/lower case)
const match = t => t.toLowerCase().includes(Q.toLowerCase());
// chkTimes(o) throws an error if the time out is not later than the time in.
const chkTimes = o => { if (o.time_in && o.time_out && o.time_out <= o.time_in) throw new Error('Time out must be later than time in.'); };

// ---------- auth ----------
// init() runs when the page opens and again after login. It checks if someone is logged in,
// reads their role from the 'profiles' table, then shows the app.
async function init() {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) { $('#login').hidden = false; $('#app').hidden = true; return; }
  const { data: p } = await sb.from('profiles').select('role,full_name').eq('id', session.user.id).maybeSingle();
  // Any role that is not 'admin' is treated as a student.
  S.role = p?.role === 'admin' ? 'admin' : 'student';
  S.name = p?.full_name || session.user.email;
  // The student number and course were saved with the account when the student signed up.
  S.sno = session.user.user_metadata?.student_number || '';
  S.course = session.user.user_metadata?.course || '';
  S.uid = session.user.id;
  $('#who').textContent = `${S.name} (${S.role})`;
  $('#login').hidden = true; $('#app').hidden = false;
  // Build the menu for this role, then load the data and draw the first page.
  buildNav(); await refresh();
}
// Login form: 'Sign in' logs in. In 'Create account' mode it calls signUpStudent() instead.
$('#loginForm').onsubmit = async e => {
  e.preventDefault();
  if (SIGNUP) return signUpStudent();
  const { data, error } = await sb.auth.signInWithPassword({ email: loginEmail($('#email').value), password: $('#password').value });
  if (error) return $('#loginErr').textContent = error.message;
  // After logging in, read the role and make sure it matches the button they chose (Admin or Student).
  const { data: p, error: pe } = await sb.from('profiles').select('role').eq('id', data.user.id).maybeSingle();
  if (pe || !p) {
    await sb.auth.signOut();
    return $('#loginErr').textContent = pe ? 'Profile error: ' + pe.message : 'Hindi mabasa ang profile (RLS o walang row).';
  }
  const role = p.role === 'admin' ? 'admin' : 'student';
  if (role !== CHOICE) {
    await sb.auth.signOut();
    return $('#loginErr').textContent = role === 'admin'
      ? 'Admin account ito. Piliin ang Admin.' : 'Student account ito. Piliin ang Student.';
  }
  $('#loginErr').textContent = ''; init();
};
// signUpStudent: checks the form, then creates the account in Supabase.
// Name, student number and course are saved with the account (user_metadata);
// a database trigger copies the name into the 'profiles' table.
async function signUpStudent() {
  const err = m => $('#loginErr').textContent = m;
  const name = $('#fullName').value.trim(), sno = cleanNo($('#email').value), pw = $('#password').value, course = $('#course').value.trim();
  if (!name) return err('Enter your full name.');
  if (!/^[a-z0-9-]{3,30}$/.test(sno)) return err('Enter a valid student number (letters, numbers, dashes only).');
  if (!course) return err('Enter your course.');
  if (pw.length < 6) return err('Password must be at least 6 characters.');
  if (pw !== $('#password2').value) return err('Passwords do not match.');
  const { data, error } = await sb.auth.signUp({ email: `${sno}@${EMAIL_DOMAIN}`, password: pw, options: { data: { full_name: name, student_number: sno, course } } });
  if (error) return err(error.message);
  if (data.user && data.user.identities?.length === 0) return err('This student number is already registered. Please sign in.');
  if (data.session) { err(''); toast('Account created. Welcome!'); return init(); }   // email confirmation is off
  // 'Confirm email' is still ON in Supabase, so no session was returned
  setMode(false);
  err('Account created, but Supabase still requires email confirmation. Turn off Confirm email (Authentication > Providers > Email).');
}
// Log out button: sign out, then reload the page (this also clears everything on screen).
$('#logout').onclick = async () => { await sb.auth.signOut(); location.reload(); };

// ---------- data ----------
// refresh() loads everything from the database into S, then draws the page.
// Students use refreshStudent() instead (they only load their own records).
async function refresh() {
  if (!isAdmin()) return refreshStudent();
  try {
    // Promise.all loads the 4 tables at the same time (faster than one after the other).
    [S.cats, S.eq, S.res, S.bor] = await Promise.all([
      run(sb.from('categories').select('*').order('name')),
      run(sb.from('equipment').select('*').order('name')),
      run(sb.from('reservations').select('*').order('reserve_date', { ascending: false })),
      run(sb.from('borrowings').select('*').order('borrow_date', { ascending: false }))]);
  } catch (e) { toast(e.message); }
  // Event places are loaded separately so the app still works if that feature is not set up yet.
  const [pl, pr] = await Promise.all([
    sb.from('event_places').select('*').order('name'),
    sb.from('place_reservations').select('*').order('reserve_date', { ascending: false })]);
  S.places = pl.data || []; S.pres = pr.data || [];
  if (pl.error || pr.error) toast((pl.error || pr.error).message);
  render();
}

// ---------- ui helpers ----------
// Admin menu: [page key, label]. The student menu (SNAV) is further down.
const NAV = [['dashboard', 'Dashboard'], ['equipment', 'Equipment'], ['reservations', 'Reservations'],
['borrowing', 'Borrowing'], ['returns', 'Returns'], ['history', 'History'], ['reports', 'Reports']];
// buildNav() draws the menu buttons for the current role.
// Clicking one sets V (the current page) and draws it.
function buildNav() {
  $('#nav').innerHTML = (isAdmin() ? NAV : SNAV).map(([k, l]) => `<button data-v="${k}">${l}</button>`).join('');
  $('#nav').onclick = e => { if (e.target.dataset.v) { V = e.target.dataset.v; render(); } };
}
// Search bar: saves the typed text in Q and re-draws. Each page filters its rows with match().
$('#q').oninput = e => { Q = e.target.value; if (isAdmin() && Q && !['equipment', 'history', 'borrowing', 'returns', 'reservations'].includes(V)) V = 'equipment'; render(); };

// tbl(headers, rows) builds an HTML table. Each row is an array of cell values.
// It shows 'No records found.' when there are no rows.
const tbl = (h, rows) => `<div class="tw"><table><thead><tr>${h.map(x => `<th>${x}</th>`).join('')}</tr></thead><tbody>${rows.length ? rows.map(r => `<tr>${r.map(c => `<td>${c}</td>`).join('')}</tr>`).join('') : `<tr><td colspan="${h.length}" class="empty">No records found.</td></tr>`}</tbody></table></div>`;
// pageTop(title, button) = the page title, with an optional button on the right.
const pageTop = (title, btn = '') => `<div class="top"><h1>${title}</h1>${btn}</div>`;

// openForm() shows the pop-up form (modal) for adding / editing.
//   fields = the inputs, vals = their current values, onSave(values) = what to do when Save is clicked.
// After a successful save it reloads the data.
function openForm(title, fields, vals, onSave) {
  $('#mTitle').textContent = title;
  $('#mBody').innerHTML = fields.map(f => `<label>${f.l}${f.t === 'select'
    ? `<select name="${f.k}" required>${f.o.map(o => `<option value="${esc(o[0])}" ${String(vals[f.k] ?? '') === String(o[0]) ? 'selected' : ''}>${esc(o[1])}</option>`).join('')}</select>`
    : `<input name="${f.k}" type="${f.t || 'text'}" value="${esc(vals[f.k] ?? f.d ?? '')}" ${f.min != null ? `min="${f.min}"` : ''} ${f.opt ? '' : 'required'}>`}</label>`).join('');
  $('#mForm').onsubmit = async e => {
    e.preventDefault();
    const o = Object.fromEntries(new FormData(e.target));
    fields.forEach(f => { if (f.t === 'number' || f.num) o[f.k] = (o[f.k] === '' ? null : +o[f.k]); });
    try { await onSave(o); $('#modal').close(); await refresh(); toast('Saved'); } catch (err) { toast(err.message); }
  };
  $('#modal').showModal();
}
// Dropdown options for choosing equipment: [id, 'Name (3 available)'].
const eqOpts = () => S.eq.map(e => [e.id, `${e.name} (${avail(e)} available)`]);

// ---------- admin filters: date / course / equipment (or place) ----------
// FS = the current filter choices of each admin page.
//   when = date preset, from/to = custom dates, course = chosen course, item = chosen equipment (or place) id.
const FS = { equipment: { when: '', from: '', to: '', course: '', item: '' }, reservations: { when: '', from: '', to: '', course: '', item: '' }, history: { when: '', from: '', to: '', course: '', item: '' } };
// norm() trims and lowercases text so 'BSIT' and ' bsit ' count as the same course.
const norm = s => String(s ?? '').trim().toLowerCase();
// Options of the Date dropdown: [value, label].
const WHEN = [['', 'Any date'], ['today', 'Today'], ['yesterday', 'Yesterday'], ['week', 'Last 7 days'], ['month', 'This month'], ['custom', 'Custom range']];
// rangeOf(filter) turns the Date choice into a [start, end] pair of dates,
// e.g. 'yesterday' -> [yesterday, yesterday]. 'Any date' gives ['', ''] (no limit).
function rangeOf(f) {
  const t = new Date(), d = n => { const x = new Date(t); x.setDate(x.getDate() + n); return ymd(x); };
  return { today: [d(0), d(0)], yesterday: [d(-1), d(-1)], week: [d(-6), d(0)], month: [ymd(new Date(t.getFullYear(), t.getMonth(), 1)), d(0)], custom: [f.from, f.to] }[f.when] || ['', ''];
}
// inRange(date, filter) = is this date inside the chosen range?
const inRange = (date, f) => { const [a, b] = rangeOf(f); return (!a || String(date) >= a) && (!b || String(date) <= b); };
// passF() = does a record pass ALL the filters (date, course and item)?
// Used by the Equipment, Reservations and History pages.
const passF = (f, date, course, item) => inRange(date, f) && (!f.course || norm(course) === f.course) && (!f.item || String(item) === f.item);
// courseOpts() collects every course found in the records (no duplicates) for the Course dropdown.
const courseOpts = () => {
  const m = new Map();
  [...S.bor, ...S.res, ...S.pres].forEach(r => { const k = norm(r.course); if (k && !m.has(k)) m.set(k, String(r.course).trim()); });
  return [...m].sort((x, y) => x[1].localeCompare(y[1]));
};
// filterBar() builds the row of filter dropdowns.
// Changing one calls setF() (below), which saves the choice and re-draws the page.
function filterBar(view, itemLabel, items) {
  const f = FS[view], sel = (cur, v) => String(cur) === String(v) ? 'selected' : '';
  const on = `onchange="setF('${view}',`;
  return `<div class="filterbar noprint">
    <label>Date<select ${on}'when',this.value)">${WHEN.map(([v, l]) => `<option value="${v}" ${sel(f.when, v)}>${l}</option>`).join('')}</select></label>` +
    (f.when === 'custom' ? `<label>From<input type="date" value="${esc(f.from)}" ${on}'from',this.value)"></label><label>To<input type="date" value="${esc(f.to)}" ${on}'to',this.value)"></label>` : '') +
    `<label>Course<select ${on}'course',this.value)"><option value="">All courses</option>${courseOpts().map(([k, l]) => `<option value="${esc(k)}" ${sel(f.course, k)}>${esc(l)}</option>`).join('')}</select></label>
    <label>${itemLabel}<select ${on}'item',this.value)"><option value="">All</option>${items.map(([id, n]) => `<option value="${id}" ${sel(f.item, id)}>${esc(n)}</option>`).join('')}</select></label>` +
    ((f.when || f.course || f.item) ? `<button class="btn" onclick="clearF('${view}')">Clear filters</button>` : '') + `</div>`;
}
// setF saves one filter choice. clearF resets all the filters of a page.
window.setF = (view, k, v) => { FS[view][k] = v; render(); };
window.clearF = view => { FS[view] = { when: '', from: '', to: '', course: '', item: '' }; render(); };

// ---------- views ----------
// render() draws the current page (V) into <div id="view">. Admins and students have different pages.
function render() {
  document.querySelectorAll('#nav button').forEach(b => b.classList.toggle('on', b.dataset.v === V));
  if (!isAdmin()) {
    $('main > header').hidden = V !== 'equipment';
    // Student: find the function for page V in this object and call it (e.g. 'borrow' -> sBorrowForm()).
    $('#view').innerHTML = ({ dashboard: sDashboard, borrow: sBorrowForm, reserve: sReserveForm, equipment: sEquipment, places: sPlaces, history: sHistory }[V])();
    return;
  }
  // Admin: same idea (e.g. V = 'history' -> adminHistory()).
  $('#view').innerHTML = ({ dashboard, equipment, reservations, borrowing, returns, history: adminHistory, reports }[V])();
}

// ---------- ADMIN PAGES ----------
// ADMIN dashboard: totals, pending requests, overdue items and the 5 latest borrowings.
function dashboard() {
  const tot = S.eq.reduce((a, e) => a + e.quantity, 0), dmg = S.eq.reduce((a, e) => a + e.damaged, 0);
  const bor = S.bor.filter(b => b.status === 'borrowed').reduce((a, b) => a + b.quantity, 0);
  const od = S.bor.filter(b => borStatus(b) === 'Overdue').length;
  const pend = S.res.filter(r => r.type === 'borrow' && r.status === 'pending').length + S.pres.filter(r => r.status === 'pending').length;
  return pageTop('Dashboard') + `<div class="stats">
    <div class="card stat t"><b>${tot}</b>Total equipment</div>
    <div class="card stat"><b>${tot - dmg - bor}</b>Available</div>
    <div class="card stat b"><b>${bor}</b>Borrowed</div>
    <div class="card stat d"><b>${dmg}</b>Damaged</div></div>
    <p class="muted">${pend ? `${pend} pending request(s) na naghihintay ng approval. ` : ''}${od ? `${od} overdue borrowing(s) need follow-up.` : 'No overdue borrowings.'}</p>
    <h3 style="margin:16px 0 8px">Recent borrowings</h3>` +
    tbl(['Borrower', 'Equipment', 'Qty', 'Date', 'Time', 'Status'],
      S.bor.slice(0, 5).map(b => [esc(b.borrower_name), esc(eqName(b.equipment_id)), b.quantity, b.borrow_date, range(b), tag(borStatus(b))]));
}

// ADMIN equipment page: the inventory table, with a category filter and the date / course / equipment filters.
// When a date or course is chosen it only lists equipment that was borrowed in that period.
function equipment() {
  const f = FS.equipment, act = !!(f.when || f.course);   // when a date/course is picked, show what was borrowed in that period
  const brw = id => S.bor.filter(b => b.equipment_id === id && passF(f, b.borrow_date, b.course, id)).reduce((s, b) => s + b.quantity, 0);
  const rows = S.eq.filter(e => (!CAT || String(e.category_id) === CAT) && (!Q || match(`${e.name} ${catName(e.category_id)} ${eqStatus(e)}`))
    && (!f.item || String(e.id) === f.item) && (!act || brw(e.id) > 0));
  const sel = S.cats.find(c => String(c.id) === CAT);
  const btns = `<div class="row">${isAdmin() ? '<button class="btn" onclick="catForm()">Add category</button>' : ''}<button class="btn primary" onclick="eqForm()">Add equipment</button></div>`;
  const opts = `<option value="">All categories (${S.eq.length})</option>` + S.cats.map(c =>
    `<option value="${c.id}" ${CAT === String(c.id) ? 'selected' : ''}>${esc(c.name)} (${S.eq.filter(e => e.category_id === c.id).length})</option>`).join('');
  const dis = sel ? '' : 'disabled title="Pumili muna ng category sa dropdown"';
  const filter = `<div class="filterbar noprint"><label>Category<select onchange="pickCat(this.value)">${opts}</select></label>` +
    (isAdmin() ? `<button class="btn" ${dis} onclick="catForm(${sel ? sel.id : 0})">Edit category</button><button class="btn danger" ${dis} onclick="catDel(${sel ? sel.id : 0})">Delete category</button>` : '') + `</div>`;
  return pageTop('Equipment', btns) + filter + filterBar('equipment', 'Equipment', S.eq.map(e => [e.id, e.name])) +
    tbl(['Name', 'Category', 'Total', 'Available', 'Borrowed', 'Damaged', 'Status', ...(act ? ['Borrowed in filter'] : []), ''], rows.map(e => [
      esc(e.name), esc(catName(e.category_id)), e.quantity, avail(e), out(e.id), e.damaged, tag(eqStatus(e)), ...(act ? [brw(e.id)] : []),
      `<button class="btn sm" onclick="eqForm(${e.id})">Edit</button> ` + (isAdmin() ? `<button class="btn sm danger" onclick="eqDel(${e.id})">Delete</button>` : '')]));
}
// NOTE: functions written as  window.name = ...  can be called from onclick="name()" in the HTML we generate.
// pickCat: the Category dropdown was changed.
window.pickCat = id => { CAT = id; render(); };
// Add / edit equipment (pop-up). Checks that damaged is not more than the total quantity.
window.eqForm = id => {
  const e = S.eq.find(x => x.id === id) || {};
  openForm(id ? 'Edit equipment' : 'Add equipment', [
    { k: 'name', l: 'Name' },
    { k: 'category_id', l: 'Category', t: 'select', num: true, o: S.cats.map(c => [c.id, c.name]) },
    { k: 'quantity', l: 'Total quantity', t: 'number', min: 0, d: 1 },
    { k: 'damaged', l: 'Damaged quantity', t: 'number', min: 0, d: 0 }], e, async o => {
      if (o.damaged > o.quantity) throw new Error('Damaged cannot exceed total quantity.');
      await run(id ? sb.from('equipment').update(o).eq('id', id) : sb.from('equipment').insert(o));
    });
};
// Delete equipment (its records are deleted too, because of the database rules).
window.eqDel = async id => { if (confirm('Delete this equipment and its records?')) { try { await run(sb.from('equipment').delete().eq('id', id)); refresh(); } catch (e) { toast(e.message); } } };

// Add / edit a category.
window.catForm = id => openForm(id ? 'Edit category' : 'Add category', [{ k: 'name', l: 'Category name' }], S.cats.find(c => c.id === id) || {},
  o => run(id ? sb.from('categories').update(o).eq('id', id) : sb.from('categories').insert(o)));
// Delete a category. Its equipment becomes 'Uncategorized'.
window.catDel = async id => {
  if (!confirm('Delete category? Equipment will become uncategorized.')) return;
  try { await run(sb.from('categories').delete().eq('id', id)); if (CAT === String(id)) CAT = ''; refresh(); } catch (e) { toast(e.message); }
};

// ---------- reservations (event places) ----------
// placeName(id) finds the name of a place from its id.
const placeName = id => S.places.find(p => p.id === id)?.name || '—';
// clash(a, b) = do two reservations use the same place on the same date at overlapping times?
// (a starts before b ends AND a ends after b starts)
const clash = (a, b) => a.place_id === b.place_id && a.reserve_date === b.reserve_date && hm(a.time_in) < hm(b.time_out) && hm(a.time_out) > hm(b.time_in);
// ADMIN reservations page: the event places and the reservation requests from students.
function reservations() {
  const places = S.places.filter(p => !Q || match(`${p.name} ${p.location || ''}`));
  const reqs = S.pres.filter(r => r.status !== 'completed' && (!Q || match(`${r.borrower_name} ${r.student_number || ''} ${placeName(r.place_id)}`)) && passF(FS.reservations, r.reserve_date, r.course, r.place_id));
  // Buttons for each request depend on its status:
  // pending -> Approve / Decline,  approved -> Mark done / Cancel.
  const acts = r => r.status === 'pending'
    ? `<button class="btn sm primary" onclick="pApprove(${r.id})">Approve</button> <button class="btn sm danger" onclick="pSet(${r.id},'cancelled')">Decline</button>`
    : r.status === 'approved'
      ? `<button class="btn sm primary" onclick="pDone(${r.id})">Mark done</button> <button class="btn sm danger" onclick="pSet(${r.id},'cancelled')">Cancel</button>` : '';
  return pageTop('Reservations', '<button class="btn primary" onclick="placeForm()">Add place</button>') +
    '<h3 style="margin:0 0 8px">Event places</h3>' +
    tbl(['Place', 'Location', 'Capacity', 'Details', ''], places.map(p => [esc(p.name), esc(p.location || '—'), p.capacity ?? '—', esc(p.description || '—'),
    `<button class="btn sm" onclick="placeForm(${p.id})">Edit</button> <button class="btn sm danger" onclick="placeDel(${p.id})">Delete</button>`])) +
    '<h3 style="margin:22px 0 8px">Reservation requests</h3>' + filterBar('reservations', 'Place', S.places.map(p => [p.id, p.name])) +
    tbl(['Student name', 'Student no.', 'Course', 'Place', 'Date', 'Time', 'Status', ''], reqs.map(r => [
      esc(r.borrower_name), esc(r.student_number || '—'), esc(r.course || '—'), esc(placeName(r.place_id)), r.reserve_date, range(r), tag(r.status), acts(r)]));
}
// Add / edit an event place (pop-up).
window.placeForm = id => openForm(id ? 'Edit place' : 'Add place', [
  { k: 'name', l: 'Place name' }, { k: 'location', l: 'Location', opt: true },
  { k: 'capacity', l: 'Capacity', t: 'number', min: 1, opt: true }, { k: 'description', l: 'Details', opt: true }],
  S.places.find(p => p.id === id) || {},
  o => run(id ? sb.from('event_places').update(o).eq('id', id) : sb.from('event_places').insert(o)));
// Delete an event place (and its reservations).
window.placeDel = async id => {
  if (!confirm('Delete this place and its reservations?')) return;
  try { await run(sb.from('event_places').delete().eq('id', id)); refresh(); } catch (e) { toast(e.message); }
};
// pSet(id, status) changes the status of an event reservation ('approved', 'cancelled', ...).
window.pSet = async (id, status) => { try { await run(sb.from('place_reservations').update({ status }).eq('id', id)); refresh(); } catch (e) { toast(e.message); } };
// Approve a reservation, but refuse if it overlaps another approved one.
window.pApprove = id => {
  const r = S.pres.find(x => x.id === id);
  const c = S.pres.find(x => x.id !== id && x.status === 'approved' && clash(r, x));
  if (c) return toast(`May approved na reservation sa ${placeName(r.place_id)} na ${hm(c.time_in)}–${hm(c.time_out)} sa petsang iyon.`);
  pSet(id, 'approved');
};
// Mark an event as done. It moves to History.
window.pDone = async id => {
  if (!confirm('Tapos na ba ang event? Mapupunta na ito sa History.')) return;
  try { await run(sb.from('place_reservations').update({ status: 'completed', completed_on: today() }).eq('id', id)); toast('Nasa History na.'); refresh(); } catch (e) { toast(e.message); }
};

// ---------- borrowing (requests galing student + active) ----------
// resSet(id, status) changes the status of a borrow request.
window.resSet = async (id, status) => { try { await run(sb.from('reservations').update({ status }).eq('id', id)); refresh(); } catch (e) { toast(e.message); } };
// Approve & lend: gagawa ng borrowing record galing sa borrow request
window.resLend = async id => {
  const r = S.res.find(x => x.id === id);
  // 1) check there is enough stock  2) copy the request into the borrowings table  3) mark the request 'fulfilled'.
  const e = S.eq.find(x => x.id === r.equipment_id);
  if (!e) return toast('Equipment not found.');
  if (r.quantity > avail(e)) return toast(`Only ${avail(e)} of ${e.name} available.`);
  try {
    await run(sb.from('borrowings').insert({
      borrower_name: r.borrower_name, student_number: r.student_number, course: r.course, equipment_id: r.equipment_id, quantity: r.quantity,
      borrow_date: today(), expected_return: r.reserve_date > today() ? r.reserve_date : today(),
      time_in: r.time_in, time_out: r.time_out, user_id: r.user_id
    }));
    await run(sb.from('reservations').update({ status: 'fulfilled' }).eq('id', id));
    toast('Lent na. Makikita na ito sa Returns.'); refresh();
  } catch (err) { toast(err.message); }
};
// ADMIN borrowing page: pending borrow requests from students + equipment that is borrowed right now.
function borrowing() {
  const f = t => !Q || match(t);
  const reqs = S.res.filter(r => r.type === 'borrow' && r.status === 'pending' && f(`${r.borrower_name} ${r.student_number || ''} ${eqName(r.equipment_id)}`));
  const rows = S.bor.filter(b => b.status === 'borrowed' && f(`${b.borrower_name} ${b.student_number || ''} ${eqName(b.equipment_id)}`));
  return pageTop('Borrowing', '<button class="btn primary" onclick="borForm()">Record borrowing</button>') +
    '<h3 style="margin:0 0 8px">Borrow requests</h3>' +
    tbl(['Student name', 'Student no.', 'Course', 'Equipment', 'Qty', 'Date', 'Time', ''], reqs.map(r => [esc(r.borrower_name), esc(r.student_number || '—'), esc(r.course || '—'), esc(eqName(r.equipment_id)),
    r.quantity, r.reserve_date, range(r),
    `<button class="btn sm primary" onclick="resLend(${r.id})">Approve &amp; lend</button> <button class="btn sm danger" onclick="resSet(${r.id},'cancelled')">Decline</button>`])) +
    '<h3 style="margin:22px 0 8px">Currently borrowed</h3>' +
    tbl(['Borrower', 'Student no.', 'Course', 'Equipment', 'Qty', 'Date', 'Time', 'Status'],
      rows.map(b => [esc(b.borrower_name), esc(b.student_number || '—'), esc(b.course || '—'), esc(eqName(b.equipment_id)), b.quantity, b.borrow_date, range(b), tag(borStatus(b))]));
}
// 'Record borrowing' pop-up: lets the admin record a borrowing directly (walk-in), without a student request.
window.borForm = () => openForm('Record borrowing', [
  { k: 'borrower_name', l: "Borrower's name" }, { k: 'student_number', l: 'Student number' }, { k: 'course', l: 'Course' },
  { k: 'equipment_id', l: 'Equipment', t: 'select', num: true, o: eqOpts() },
  { k: 'quantity', l: 'Quantity', t: 'number', min: 1, d: 1 }, { k: 'borrow_date', l: 'Date', t: 'date', d: today() },
  { k: 'time_in', l: 'Time in', t: 'time' }, { k: 'time_out', l: 'Time out', t: 'time' }], {}, async o => {
    const e = S.eq.find(x => x.id === o.equipment_id);
    if (o.quantity > avail(e)) throw new Error(`Only ${avail(e)} of ${e.name} available.`);
    chkTimes(o);
    o.expected_return = o.borrow_date;
    await run(sb.from('borrowings').insert(o));
  });

// ---------- returns ----------
// ADMIN returns page: everything still borrowed, with a button to confirm the return.
function returns() {
  const rows = S.bor.filter(b => b.status === 'borrowed' && (!Q || match(`${b.borrower_name} ${b.student_number || ''} ${eqName(b.equipment_id)}`)));
  return pageTop('Returns') + tbl(['Borrower', 'Student no.', 'Course', 'Equipment', 'Qty', 'Date', 'Time', 'Status', ''],
    rows.map(b => [esc(b.borrower_name), esc(b.student_number || '—'), esc(b.course || '—'), esc(eqName(b.equipment_id)), b.quantity, b.borrow_date, range(b), tag(borStatus(b)),
    `<button class="btn sm primary" onclick="markReturned(${b.id})">Confirm returned</button>`]));
}
// Confirm a return: status becomes 'returned' and today's date is saved. The record then shows in History.
window.markReturned = async id => {
  if (!confirm('Confirm na naibalik na ang equipment? Mapupunta na ito sa History.')) return;
  try { await run(sb.from('borrowings').update({ status: 'returned', actual_return: today() }).eq('id', id)); toast('Return confirmed. Nasa History na.'); refresh(); } catch (e) { toast(e.message); }
};

// ---------- history (returned lang) ----------
// Column titles (HH) and row values (histVals) of the borrowing history table.
// They are also reused by the Reports page and the CSV export.
const HH = ['Borrower', 'Student no.', 'Course', 'Equipment', 'Qty', 'Date', 'Time in', 'Time out', 'Returned on', 'Status'];
const histVals = (b, st) => [b.borrower_name, b.student_number || '', b.course || '', eqName(b.equipment_id), b.quantity, b.borrow_date, hm(b.time_in), hm(b.time_out), b.actual_return || '', st];
// ADMIN history page: returned equipment and completed events, with the filters.
function adminHistory() {
  const f = t => !Q || match(t);
  const bor = S.bor.filter(b => b.status === 'returned' && f(`${b.borrower_name} ${b.student_number || ''} ${eqName(b.equipment_id)}`) && passF(FS.history, b.borrow_date, b.course, b.equipment_id));
  const ev = S.pres.filter(r => r.status === 'completed' && f(`${r.borrower_name} ${r.student_number || ''} ${placeName(r.place_id)}`) && passF(FS.history, r.reserve_date, r.course, null));   // picking an equipment hides event rows
  return pageTop('History') + filterBar('history', 'Equipment', S.eq.map(e => [e.id, e.name])) + '<h3 style="margin:0 0 8px">Equipment borrowed</h3>' +
    tbl(HH, bor.map(b => histVals(b, 'Returned').map((v, i) => i === 9 ? tag(v) : esc(v === '' ? '—' : v)))) +
    '<h3 style="margin:22px 0 8px">Event reservations</h3>' +
    tbl(['Student name', 'Student no.', 'Course', 'Place', 'Date', 'Time in', 'Time out', 'Completed on'], ev.map(r => [esc(r.borrower_name), esc(r.student_number || '—'), esc(r.course || '—'),
    esc(placeName(r.place_id)), r.reserve_date, hm(r.time_in) || '—', hm(r.time_out) || '—', r.completed_on || '—']));
}

// ---------- reports ----------
// Reports page. reportData() prepares the table (headers + rows) of the chosen report;
// both the screen and the CSV export use it.
function reportData() {
  if (R.type === 'equipment') return {
    h: ['Equipment', 'Category', 'Total', 'Available', 'Borrowed', 'Damaged', 'Status'],
    rows: S.eq.map(e => [e.name, catName(e.category_id), e.quantity, avail(e), out(e.id), e.damaged, eqStatus(e)])
  };
  const list = S.bor.filter(b => (!R.from || b.borrow_date >= R.from) && (!R.to || b.borrow_date <= R.to));
  return { h: HH, rows: list.map(b => histVals(b, borStatus(b))) };
}
// reports() draws the Reports page: choose a report, set dates, print or export.
function reports() {
  const d = reportData();
  return pageTop('Reports') + `<div class="row noprint" style="margin-bottom:14px">
    <label>Report<select onchange="R.type=this.value;render()"><option value="equipment" ${R.type === 'equipment' ? 'selected' : ''}>Equipment inventory</option><option value="borrowing" ${R.type === 'borrowing' ? 'selected' : ''}>Borrowing</option></select></label>
    ${R.type === 'borrowing' ? `<label>From<input type="date" value="${R.from}" onchange="R.from=this.value;render()"></label><label>To<input type="date" value="${R.to}" onchange="R.to=this.value;render()"></label>` : ''}
    <button class="btn" onclick="window.print()">Print</button><button class="btn primary" onclick="csv()">Export CSV</button></div>
    <p class="muted">Generated ${new Date().toLocaleString()} — ${d.rows.length} record(s)</p>` + tbl(d.h, d.rows.map(r => r.map(esc)));
}
// Export CSV: builds a CSV file from the report table and downloads it.
// q() wraps each value in quotes (and doubles any quote inside) so commas don't break the columns.
window.csv = () => {
  const d = reportData(), q = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const blob = new Blob([[d.h, ...d.rows].map(r => r.map(q).join(',')).join('\n')], { type: 'text/csv' });
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: `${R.type}-report-${today()}.csv` });
  a.click(); URL.revokeObjectURL(a.href);
};

// ---------- student ----------
// ---------- STUDENT PAGES ----------
// SNAV = the student menu.
const SNAV = [['dashboard', 'Dashboard'], ['borrow', 'Borrow Equipment'], ['reserve', 'Make Reservation'], ['equipment', 'View Equipment'], ['places', 'Event Places'], ['history', 'My History']];
// a record is mine if it carries my user id OR my student number (covers records made before user_id existed)
const MINE = () => S.sno ? `user_id.eq.${S.uid},student_number.ilike.${S.sno}` : `user_id.eq.${S.uid}`;
// refreshStudent() loads ONLY the student's own records (MINE filter) plus the shared data
// (equipment availability, event places, approved bookings).
async function refreshStudent() {
  const [e, r, b, p, pr, bk] = await Promise.all([
    sb.from('equipment_availability').select('*').order('name'),
    sb.from('reservations').select('id,type,quantity,reserve_date,time_in,time_out,status,equipment(name)').eq('type', 'borrow').or(MINE()).neq('status', 'fulfilled').order('reserve_date', { ascending: false }).limit(30),
    sb.from('borrowings').select('id,quantity,borrow_date,expected_return,time_in,time_out,actual_return,status,equipment(name)').or(MINE()).order('borrow_date', { ascending: false }),
    sb.from('event_places').select('*').order('name'),
    sb.from('place_reservations').select('id,place_id,reserve_date,time_in,time_out,status,completed_on,event_places(name)').or(MINE()).order('reserve_date', { ascending: false }).limit(50),
    sb.from('place_bookings').select('*').gte('reserve_date', today()).order('reserve_date')]);
  const err = e.error || r.error || b.error || pr.error;
  if (err) toast(err.message);
  S.sEq = e.data || []; S.mine = r.data || []; S.myBor = b.data || []; S.places = p.data || []; S.plErr = !!p.error;
  S.myPres = pr.data || []; S.bookings = bk.data || [];
  render();
}
// The equipment list for the student, filtered by the search bar.
const sFiltered = () => (S.sEq || []).filter(e => !Q || match(`${e.name} ${e.category_name || ''}`));
// STUDENT dashboard: counts, plus their own requests, borrowed items and event reservations.
function sDashboard() {
  const open = S.myPres.filter(r => r.status !== 'completed');
  const n = s => S.mine.filter(r => r.status === s).length + open.filter(r => r.status === s).length;
  const active = S.myBor.filter(b => b.status === 'borrowed');
  return pageTop('Dashboard') + `<div class="stats">
    <div class="card stat"><b>${S.sEq.reduce((a, e) => a + e.available, 0)}</b>Equipment available</div>
    <div class="card stat b"><b>${n('pending')}</b>Pending requests</div>
    <div class="card stat t"><b>${n('approved')}</b>Approved</div>
    <div class="card stat d"><b>${active.length}</b>Currently borrowed</div></div>
    <h3 style="margin:16px 0 8px">My borrow requests</h3>` +
    tbl(['Equipment', 'Qty', 'Date', 'Time', 'Status', ''], S.mine.map(r => [esc(r.equipment?.name || '—'), r.quantity, r.reserve_date, range(r), tag(r.status),
    r.status === 'pending' ? `<button class="btn sm danger" onclick="sCancel(${r.id})">Cancel</button>` : ''])) +
    `<h3 style="margin:22px 0 8px">Currently borrowed</h3>` +
    tbl(['Equipment', 'Qty', 'Date', 'Time', 'Status'], active.map(b => [esc(b.equipment?.name || '—'), b.quantity, b.borrow_date, range(b), tag(borStatus(b))])) +
    `<h3 style="margin:22px 0 8px">My event reservations</h3>` +
    tbl(['Place', 'Date', 'Time', 'Status', ''], open.map(r => [esc(r.event_places?.name || '—'), r.reserve_date, range(r), tag(r.status),
    r.status === 'pending' ? `<button class="btn sm danger" onclick="sPCancel(${r.id})">Cancel</button>` : '']));
}

// ---------- side panels for the student forms ----------
// steps(list) builds a numbered list; kv(rows) builds a label / value list. Both only create small pieces of HTML.
const steps = list => `<ol class="steps">${list.map(s => `<li>${s}</li>`).join('')}</ol>`;
const kv = rows => `<dl class="kv">${rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>`;
// Side panel of the Borrow form: details of the selected equipment + how the process works.
function eqSideHTML(id) {
  const e = (S.sEq || []).find(x => x.id === +id);
  const info = e
    ? `<h3>${esc(e.name)}</h3>${kv([['Category', esc(e.category_name || 'Uncategorized')], ['Available now', `${e.available} of ${e.total}`]])}`
    : `<h3>Equipment details</h3><p class="muted">Pick an equipment to see its category and how many are available.</p>`;
  return `<div class="side card">${info}</div>
    <div class="side card"><h3>How it works</h3>${steps([
    'Fill in the form and submit your request.',
    'The admin reviews it and approves or declines.',
    'Once approved, pick up the equipment at your time in.',
    'Return it on time. The admin confirms the return.'])}</div>`;
}
// Side panel of the Reservation form: details of the selected place and the times already booked on the chosen date.
function placeSideHTML(pid, date) {
  const p = (S.places || []).find(x => x.id === +pid);
  let info;
  if (!p) info = `<h3>Place details</h3><p class="muted">Pick a place to see its details and the times that are already booked.</p>`;
  else {
    const booked = (S.bookings || []).filter(b => b.place_id === p.id && b.reserve_date === date);
    info = `<h3>${esc(p.name)}</h3>${kv([['Location', esc(p.location || '—')], ['Capacity', p.capacity ?? '—'], ['About', esc(p.description || '—')]])}
      <h3 style="margin-top:16px">Booked on ${esc(date)}</h3>` + (booked.length
        ? `<ul class="slots">${booked.map(b => `<li>${range(b)}</li>`).join('')}</ul>`
        : `<p class="muted">No approved bookings yet. The whole day is open.</p>`);
  }
  return `<div class="side card">${info}</div>
    <div class="side card"><h3>Before you submit</h3>${steps([
    'Your reservation stays pending until the admin approves it.',
    'Times that overlap an approved booking are rejected.',
    'You can cancel while it is still pending.'])}</div>`;
}
// These run whenever the form changes, to refresh the side panel.
window.sEqSide = f => { $('#sideBox').innerHTML = eqSideHTML(f.equipment_id.value); };
window.sPlaceSide = f => { $('#sideBox').innerHTML = placeSideHTML(f.place_id.value, f.reserve_date.value); };
// STUDENT form: Borrow Equipment. The date is fixed to today. The panel on the right updates when equipment is picked.
function sBorrowForm() {
  const d = today();
  const items = (S.sEq || []).filter(e => e.available > 0);
  return pageTop('Borrow Equipment') +
    `<p class="muted" style="margin-bottom:14px">Punan ang form para humiram ngayong araw. Ia-approve ito ng admin.</p>
    <div class="split"><form class="card sform" onsubmit="sSubmit(event)" onchange="sEqSide(this)">
      <label>Borrower's name<input name="borrower_name" value="${esc(S.name)}" required></label>
      <label>Student number<input name="student_number" value="${esc(S.sno)}" required></label>
      <label>Course<input name="course" value="${esc(S.course)}" placeholder="e.g. BSIT" required></label>
      <label>Date<input name="reserve_date" type="date" value="${d}" min="${d}" readonly required></label>
      <div class="two"><label>Time in<input name="time_in" type="time" required></label><label>Time out<input name="time_out" type="time" required></label></div>
      <label>Equipment<select name="equipment_id" required>${items.length
      ? '<option value="">Select equipment…</option>' + items.map(e => `<option value="${e.id}">${esc(e.name)} (${e.available} available)</option>`).join('')
      : '<option value="">Walang available na equipment</option>'}</select></label>
      <label>Quantity<input name="quantity" type="number" min="1" value="1" required></label>
      <button class="btn primary" ${items.length ? '' : 'disabled'}>Submit request</button>
    </form><div class="sidebox" id="sideBox">${eqSideHTML('')}</div></div>
    <h3 style="margin:22px 0 8px">My pending / approved requests</h3>` +
    tbl(['Equipment', 'Qty', 'Date', 'Time', 'Status', ''], S.mine.map(r => [esc(r.equipment?.name || '—'), r.quantity, r.reserve_date, range(r), tag(r.status),
    r.status === 'pending' ? `<button class="btn sm danger" onclick="sCancel(${r.id})">Cancel</button>` : ''])) +
    `<h3 style="margin:22px 0 8px">My currently borrowed</h3>` +
    tbl(['Equipment', 'Qty', 'Date', 'Time', 'Return by', 'Status'], S.myBor.filter(b => b.status === 'borrowed').map(b => [esc(b.equipment?.name || '—'), b.quantity, b.borrow_date, range(b), b.expected_return, tag(borStatus(b))]));
}
// Submit a borrow request: check everything (equipment, quantity, times, date),
// then save it as a 'pending' reservation of type 'borrow'. The admin approves it later.
window.sSubmit = async ev => {
  ev.preventDefault();
  const o = Object.fromEntries(new FormData(ev.target));
  o.equipment_id = +o.equipment_id; o.quantity = +o.quantity;
  const e = S.sEq.find(x => x.id === o.equipment_id);
  try {
    if (!e) throw new Error('Pumili ng equipment.');
    if (o.quantity < 1 || o.quantity > e.available) throw new Error(`Quantity must be between 1 and ${e.available}.`);
    chkTimes(o);
    if (o.reserve_date < today()) throw new Error('Hindi pwede ang past date.');
    await run(sb.from('reservations').insert({ ...o, type: 'borrow' }));
    toast('Naipasa na ang request. Hintayin ang approval ng admin.');
    V = 'dashboard'; await refreshStudent();
  } catch (err) { toast(err.message); }
};
// Form: Make Reservation (event place)
// STUDENT form: Make Reservation (event place). Approved bookings are listed below the form.
function sReserveForm() {
  const d = today();
  const nm = id => S.places.find(p => p.id === id)?.name || '—';
  return pageTop('Make Reservation') +
    `<p class="muted" style="margin-bottom:14px">Punan ang form para mag-reserve ng place para sa event. Ia-approve ito ng admin.</p>
    <div class="split"><form class="card sform" onsubmit="sReserveSubmit(event)" onchange="sPlaceSide(this)">
      <label>Student name<input name="borrower_name" value="${esc(S.name)}" required></label>
      <label>Student number<input name="student_number" value="${esc(S.sno)}" required></label>
      <label>Course<input name="course" value="${esc(S.course)}" placeholder="e.g. BSIT" required></label>
      <label>Place<select name="place_id" required>${S.places.length
      ? '<option value="">Select place…</option>' + S.places.map(p => `<option value="${p.id}">${esc(p.name)}${p.capacity ? ` (capacity ${p.capacity})` : ''}</option>`).join('')
      : '<option value="">Wala pang place</option>'}</select></label>
      <label>Date<input name="reserve_date" type="date" value="${d}" min="${d}" required></label>
      <div class="two"><label>Time in<input name="time_in" type="time" required></label><label>Time out<input name="time_out" type="time" required></label></div>
      <button class="btn primary" ${S.places.length ? '' : 'disabled'}>Submit reservation</button>
    </form><div class="sidebox" id="sideBox">${placeSideHTML('', d)}</div></div>
    <h3 style="margin:22px 0 8px">Naka-book na (approved)</h3>` +
    tbl(['Place', 'Date', 'Time'], (S.bookings || []).map(x => [esc(nm(x.place_id)), x.reserve_date, range(x)]));
}
// Submit an event reservation: check the form, make sure it doesn't overlap an approved booking,
// then save it as pending.
window.sReserveSubmit = async ev => {
  ev.preventDefault();
  const o = Object.fromEntries(new FormData(ev.target));
  o.place_id = +o.place_id;
  try {
    if (!o.place_id) throw new Error('Pumili ng place.');
    chkTimes(o);
    if (o.reserve_date < today()) throw new Error('Hindi pwede ang past date.');
    const c = (S.bookings || []).find(x => clash(o, x));
    if (c) throw new Error(`Booked na ang place na iyon ng ${hm(c.time_in)}–${hm(c.time_out)} sa petsang iyon.`);
    await run(sb.from('place_reservations').insert(o));
    toast('Naipasa na ang reservation. Hintayin ang approval ng admin.');
    V = 'dashboard'; await refreshStudent();
  } catch (err) { toast(err.message); }
};
// STUDENT 'View Equipment': a read-only list of equipment and how many are available.
function sEquipment() {
  return pageTop('View Equipment') + tbl(['Equipment', 'Category', 'Total', 'Available', 'Status'], sFiltered().map(e => [
    esc(e.name), esc(e.category_name || 'Uncategorized'), e.total, e.available,
    e.available > 0 ? tag('Available') : '<span class="tag Damaged">Unavailable</span>']));
}
// STUDENT 'Event Places': the places they can reserve.
function sPlaces() {
  return pageTop('Event Places') + (S.plErr ? '<p class="muted">Hindi pa naka-setup ang Event Places. Patakbuhin ang places_setup.sql.</p>' : '') +
    tbl(['Place', 'Location', 'Capacity', 'Details'], S.places.map(p => [esc(p.name), esc(p.location || '—'), p.capacity ?? '—', esc(p.description || '—')]));
}
// History ng student: naibalik na equipment at natapos na event (na-confirm ng admin) lang
function sHistory() {
  const rows = S.myBor.filter(b => b.status === 'returned');
  const ev = S.myPres.filter(r => r.status === 'completed');
  return pageTop('My History') + '<p class="muted" style="margin-bottom:14px">Dito lalabas ang mga naibalik na equipment at natapos na reservation na na-confirm ng admin.</p>' +
    '<h3 style="margin:0 0 8px">Equipment borrowed</h3>' +
    tbl(['Equipment', 'Qty', 'Date', 'Time in', 'Time out', 'Returned on'], rows.map(b => [esc(b.equipment?.name || '—'), b.quantity, b.borrow_date, hm(b.time_in) || '—', hm(b.time_out) || '—', b.actual_return || '—'])) +
    '<h3 style="margin:22px 0 8px">Event reservations</h3>' +
    tbl(['Place', 'Date', 'Time in', 'Time out', 'Completed on'], ev.map(r => [esc(r.event_places?.name || '—'), r.reserve_date, hm(r.time_in) || '—', hm(r.time_out) || '—', r.completed_on || '—']));
}
// Students can cancel their own requests while they are still pending.
window.sCancel = async id => {
  if (!confirm('I-cancel ang request na ito?')) return;
  try { await run(sb.from('reservations').update({ status: 'cancelled' }).eq('id', id)); toast('Cancelled'); refresh(); } catch (e) { toast(e.message); }
};
// Same, for event reservations.
window.sPCancel = async id => {
  if (!confirm('I-cancel ang reservation na ito?')) return;
  try { await run(sb.from('place_reservations').update({ status: 'cancelled' }).eq('id', id)); toast('Cancelled'); refresh(); } catch (e) { toast(e.message); }
};

init();