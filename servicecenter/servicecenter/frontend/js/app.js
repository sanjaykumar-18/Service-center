/* ServiceCenter — UI. Single page: login and dashboard never navigate away from index.html. */
(() => {
  const $ = s => document.querySelector(s);
  const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const inr = n => '₹' + Number(n).toLocaleString('en-IN');
  const fmtDate = d => new Date(d + 'T00:00:00').toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
  const fmtTime = iso => new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  const slotLabel = s => { const h = +s.split(':')[0]; return (h % 12 || 12) + ':00 ' + (h < 12 ? 'AM' : 'PM'); };
  const isoDate = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  const addDays = n => { const d = new Date(); d.setDate(d.getDate() + n); return isoDate(d); };
  const svc = id => API.SERVICES.find(s => s.id === id);
  const statusClass = s => 'st-' + s.toLowerCase().replace(/\s+/g, '-');
  const badge = s => `<span class="badge ${statusClass(s)}">${esc(s)}</span>`;

  const state = { role: 'customer', creating: false, user: null, page: 'dashboard', draft: null, payDraft: null, last: null, filter: 'All' };
  const emptyPay = () => ({ payMethod: 'upi', upiId: '', cardNo: '', cardName: '', cardExp: '', cardCvv: '', bank: '' });
  const emptyDraft = () => ({ step: 1, vehicleType: 'car', make: '', model: '', reg: '', odo: '', services: [], date: addDays(1), slot: '', pickup: false, address: '', notes: '', ...emptyPay() });

  const NAV = {
    customer: [['dashboard', '🏠', 'Dashboard'], ['book', '➕', 'Book a Service'], ['bookings', '📋', 'My Bookings']],
    mechanic: [['dashboard', '🏠', 'Dashboard'], ['open', '📥', 'Open Jobs'], ['bookings', '🛠️', 'My Jobs']],
    admin:    [['dashboard', '🏠', 'Dashboard'], ['bookings', '📋', 'All Bookings'], ['team', '👥', 'Mechanics'], ['catalog', '💰', 'Service Prices']]
  };
  const TITLES = {
    dashboard: ['OVERVIEW', 'Dashboard'], open: ['AVAILABLE', 'Open Jobs'], book: ['NEW BOOKING', 'Book a Service'], bookings: ['MANAGE', 'Bookings'],
    confirmation: ['ALL SET', 'Booking Confirmed'], team: ['TEAM', 'Mechanics'], catalog: ['PRICING', 'Service Prices']
  };

  /* ---------- toast / modal ---------- */
  let toastTimer;
  const toast = (msg, type) => {
    const t = $('#toast'); t.textContent = msg; t.className = 'toast show ' + (type || '');
    clearTimeout(toastTimer); toastTimer = setTimeout(() => t.className = 'toast', 3500);
  };
  const openModal = html => {
    closeModal();
    const m = document.createElement('div'); m.className = 'modal-backdrop'; m.id = 'modal';
    m.innerHTML = `<div class="modal"><button class="modal-close" data-action="close-modal" aria-label="Close">✕</button>${html}</div>`;
    document.body.appendChild(m);
  };
  const closeModal = () => { const m = $('#modal'); if (m) m.remove(); };

  /* ---------- auth ---------- */
  const fillDemo = () => {
    const sel = $('#personSelect'), users = API.demoUsers(state.role);
    sel.innerHTML = users.map(u => `<option value="${u.id}">${esc(u.name)} — ${esc(u.email)}</option>`).join('');
    const apply = () => { const u = users.find(x => x.id === sel.value); if (u) { $('#loginEmail').value = u.email; $('#loginPassword').value = u.password; } };
    sel.onchange = apply; apply();
  };
  const setCreating = on => {
    state.creating = on;
    $('#personWrap').classList.toggle('hidden', on);
    $('#newPersonFields').classList.toggle('hidden', !on);
    $('#newPersonButton').textContent = on ? '← Back to sign in' : '+ Create a new profile';
    $('#loginButton').firstChild.textContent = on ? 'Create account ' : 'Continue to dashboard ';
    if (on) { $('#loginEmail').value = ''; $('#loginPassword').value = ''; } else fillDemo();
    $('#authError').textContent = '';
  };
  const showAuthError = m => { const e = $('#authError'); e.textContent = m; e.style.display = m ? 'block' : 'none'; };

  $('#roleTabs').addEventListener('click', e => {
    const b = e.target.closest('.role-tab'); if (!b) return;
    document.querySelectorAll('.role-tab').forEach(t => t.classList.toggle('active', t === b));
    state.role = b.dataset.role;
    if (state.role !== 'customer' && state.creating) setCreating(false);
    $('#newPersonButton').classList.toggle('hidden', state.role !== 'customer');
    if (!state.creating) fillDemo();
    showAuthError('');
  });
  $('#newPersonButton').addEventListener('click', () => setCreating(!state.creating));

  $('#loginForm').addEventListener('submit', e => {
    e.preventDefault(); // never reload / bounce back to the index page
    try {
      const email = $('#loginEmail').value, pw = $('#loginPassword').value;
      state.user = state.creating
        ? API.register({ name: $('#loginName').value, email, phone: $('#loginPhone').value, password: pw })
        : API.login(state.role, email, pw);
      showAuthError(''); enterDashboard('dashboard');
    } catch (err) { showAuthError(err.message); }
  });
  $('#logoutButton').addEventListener('click', () => {
    API.logout(); state.user = null; state.draft = null;
    $('#dashboardView').classList.add('hidden'); $('#authView').classList.remove('hidden');
    setCreating(false); history.replaceState(null, '', location.pathname);
  });

  const enterDashboard = page => {
    $('#authView').classList.add('hidden'); $('#dashboardView').classList.remove('hidden');
    const u = state.user;
    $('#userName').textContent = u.name; $('#userRole').textContent = u.role[0].toUpperCase() + u.role.slice(1);
    $('#avatar').textContent = u.name.split(/\s+/).map(w => w[0]).join('').slice(0, 2).toUpperCase();
    go(page);
  };

  /* ---------- navigation ---------- */
  const go = page => {
    state.page = page; state.filter = 'All';
    if (page === 'book' && !state.draft) state.draft = emptyDraft();
    history.replaceState(null, '', '#' + page);
    render(); $('#sidebar').classList.remove('open'); window.scrollTo(0, 0);
  };
  const render = () => {
    const u = state.user, page = state.page, t = TITLES[page] || TITLES.dashboard;
    $('#pageEyebrow').textContent = t[0];
    $('#pageTitle').textContent = page === 'bookings' && u.role === 'mechanic' ? 'My Jobs' : t[1];
    const active = page === 'confirmation' ? 'book' : page;
    $('#sideNav').innerHTML = NAV[u.role].map(n => `<a href="#${n[0]}" class="nav-item ${n[0] === active ? 'active' : ''}" data-nav="${n[0]}"><span>${n[1]}</span>${n[2]}</a>`).join('');
    const views = { dashboard: vDashboard, open: vOpen, book: vBook, bookings: vBookings, confirmation: vConfirmation, team: vTeam, catalog: vCatalog };
    $('#dashboardContent').innerHTML = (views[page] || vDashboard)();
  };

  /* ---------- shared pieces ---------- */
  const vehicleLine = v => `${v.type === 'car' ? '🚗' : '🏍️'} ${esc(v.make)} ${esc(v.model)} · ${esc(v.reg)}`;
  const serviceNames = b => b.services.map(id => (svc(id) || {}).name).filter(Boolean);
  const statCard = (icon, label, value, tone) => `<div class="stat-card ${tone || ''}"><div class="stat-icon">${icon}</div><div><strong>${value}</strong><span>${label}</span></div></div>`;
  const empty = (icon, title, text, btn) => `<div class="empty"><div class="empty-icon">${icon}</div><h3>${title}</h3><p>${text}</p>${btn || ''}</div>`;

  const bookingRow = b => `<tr>
      <td><strong>${esc(b.id)}</strong></td>
      <td>${vehicleLine(b.vehicle)}</td>
      <td class="muted">${esc(serviceNames(b).join(', '))}</td>
      <td>${fmtDate(b.date)}<br><small class="muted">${slotLabel(b.slot)}</small></td>
      ${state.user.role !== 'customer' ? `<td>${esc(b.customerName)}</td>` : ''}
      ${state.user.role === 'admin' ? `<td>${b.mechanicId ? esc(API.userName(b.mechanicId)) : '<em class="muted">Unassigned</em>'}</td>` : ''}
      <td>${badge(b.status)}</td>
      <td>${payBadge(b.payment || { status: 'Unpaid' })}</td>
      <td><strong>${inr(b.quote.total)}</strong></td>
      <td><button class="btn-small" data-action="details" data-id="${b.id}">View</button></td></tr>`;
  const bookingTable = list => {
    const u = state.user;
    return `<div class="table-wrap"><table><thead><tr><th>ID</th><th>Vehicle</th><th>Services</th><th>Schedule</th>${u.role !== 'customer' ? '<th>Customer</th>' : ''}${u.role === 'admin' ? '<th>Mechanic</th>' : ''}<th>Status</th><th>Payment</th><th>Total</th><th></th></tr></thead><tbody>${list.map(bookingRow).join('')}</tbody></table></div>`;
  };

  const timeline = b => {
    if (b.status === 'Cancelled') return `<div class="cancelled-note">❌ This booking was cancelled.</div>`;
    const idx = API.STATUS_FLOW.indexOf(b.status);
    return `<ol class="steps-track">${API.STATUS_FLOW.map((s, i) => `<li class="${i < idx ? 'done' : i === idx ? 'current' : ''}"><i>${i < idx ? '✓' : i + 1}</i><span>${s}</span></li>`).join('')}</ol>`;
  };
  const priceBox = (q, type, serviceIds) => `<div class="price-box">
      ${serviceIds.map(id => `<div><span>${esc(svc(id).name)}</span><span>${inr(svc(id).price[type])}</span></div>`).join('')}
      ${q.pickup ? `<div><span>Pick-up & drop</span><span>${inr(q.pickup)}</span></div>` : ''}
      <div><span>GST (18%)</span><span>${inr(q.tax)}</span></div>
      <div class="total"><span>Estimated total</span><span>${inr(q.total)}</span></div></div>`;

  /* ---------- dashboards ---------- */
  function vDashboard() {
    const u = state.user, s = API.stats(u), list = API.bookingsFor(u);
    const recent = list.slice(0, 5);
    let cards = '';
    if (u.role === 'customer') cards = statCard('📋', 'Total bookings', s.total) + statCard('⏳', 'Awaiting / confirmed', s.pending + s.confirmed, 'amber') + statCard('🛠️', 'In workshop', s.active, 'blue') + statCard('✅', 'Completed', s.completed, 'green') + statCard('💳', 'Amount due', inr(s.outstanding), 'amber');
    if (u.role === 'mechanic') cards = statCard('📌', 'Assigned jobs', s.total) + statCard('🗓️', 'To start', s.confirmed, 'amber') + statCard('🛠️', 'In progress', s.active, 'blue') + statCard('✅', 'Completed', s.completed, 'green') + statCard('📥', 'Open jobs to accept', API.openJobs().length, 'amber');
    if (u.role === 'admin') cards = statCard('📋', 'All bookings', s.total) + statCard('🆕', 'Need assignment', s.pending, 'amber') + statCard('💰', 'Payments collected', inr(s.collected), 'green') + statCard('💳', 'Outstanding', inr(s.outstanding), 'blue') + statCard('🔎', 'Payments to verify', s.toVerify, 'amber');
    const hero = u.role === 'customer'
      ? `<div class="hero-card"><div><h2>Hello, ${esc(u.name.split(' ')[0])} 👋</h2><p>Book a service in under a minute and track it live.</p></div><button class="btn-primary" data-action="nav" data-page="book">➕ Book a service</button></div>` : '';
    return `${hero}<div class="stat-grid">${cards}</div>
      <div class="card"><div class="card-head"><h3>${u.role === 'mechanic' ? 'Your latest jobs' : 'Recent bookings'}</h3><button class="text-button" data-action="nav" data-page="bookings">View all →</button></div>
      ${recent.length ? bookingTable(recent) : empty('🧰', 'Nothing here yet', u.role === 'customer' ? 'Your first booking will show up here.' : 'No bookings to show.', u.role === 'customer' ? '<button class="btn-primary" data-action="nav" data-page="book">Book now</button>' : '')}</div>`;
  }

  function vBookings() {
    const u = state.user, all = API.bookingsFor(u);
    const filters = ['All', ...API.STATUS_FLOW, 'Cancelled'];
    const list = state.filter === 'All' ? all : all.filter(b => b.status === state.filter);
    return `<div class="card"><div class="chips">${filters.map(f => `<button class="chip ${f === state.filter ? 'active' : ''}" data-action="filter" data-f="${f}">${f}${f === 'All' ? ` (${all.length})` : ''}</button>`).join('')}</div>
      ${list.length ? bookingTable(list) : empty('🔍', 'No bookings found', 'Try a different filter.', u.role === 'customer' ? '<button class="btn-primary" data-action="nav" data-page="book">Book a service</button>' : '')}</div>`;
  }

  function vOpen() {
    const list = API.openJobs();
    if (!list.length) return `<div class="card">${empty('🎉', 'No open jobs right now', 'New customer bookings will appear here. Check back soon.')}</div>`;
    return `<p class="muted">Unassigned bookings — accept one to add it to your jobs. First come, first served.</p><div class="open-grid">${list.map(b => `<div class="card open-card"><div class="card-head"><h3>${esc(b.id)}</h3><strong>${inr(b.quote.total)}</strong></div>
      <p>${vehicleLine(b.vehicle)}</p><p class="muted">${esc(serviceNames(b).join(', '))}</p><p>📅 ${fmtDate(b.date)} · 🕒 ${slotLabel(b.slot)}</p><p class="muted">⏱️ about ${b.quote.hours} hr · ${b.pickup ? '🚚 Pick-up needed' : '🏢 Drop at workshop'}</p>
      <div class="open-actions"><button class="btn-ghost" data-action="details" data-id="${b.id}">View</button><button class="btn-primary" data-action="accept" data-id="${b.id}">✋ Accept job</button></div></div>`).join('')}</div>`;
  }

  function vTeam() {
    const all = API.bookingsFor(state.user);
    return `<div class="team-grid">${API.mechanics().map(m => {
      const jobs = all.filter(b => b.mechanicId === m.id), open = jobs.filter(b => !['Completed', 'Cancelled'].includes(b.status)).length;
      return `<div class="card team-card"><div class="avatar big">${esc(m.name.split(' ').map(w => w[0]).join('').slice(0, 2))}</div><h3>${esc(m.name)}</h3><p class="muted">${esc(m.skill || 'General')}</p><p>${esc(m.phone)}</p><div class="team-stats"><span><b>${open}</b> open</span><span><b>${jobs.length - open}</b> done</span></div></div>`;
    }).join('')}</div>`;
  }
  function vCatalog() {
    return `<div class="card"><div class="table-wrap"><table><thead><tr><th>Service</th><th>Duration</th><th>Car</th><th>Bike</th></tr></thead><tbody>${API.SERVICES.map(s => `<tr><td>${s.icon} <strong>${esc(s.name)}</strong><br><small class="muted">${esc(s.desc)}</small></td><td>${s.hours} hr</td><td>${s.price.car ? inr(s.price.car) : '—'}</td><td>${s.price.bike ? inr(s.price.bike) : '—'}</td></tr>`).join('')}</tbody></table></div></div>`;
  }

  /* ---------- payments ---------- */
  const payLabel = id => { const m = API.PAY_METHODS.find(x => x.id === id); return m ? m.icon + ' ' + m.name : '—'; };
  const payForm = (o, attr, target) => {
    const f = (name, label, ph, extra) => `<div><label>${label}</label><input ${attr}="${name}" value="${esc(o[name])}" placeholder="${ph}" autocomplete="off" ${extra || ''}></div>`;
    let detail = '';
    if (o.payMethod === 'upi') detail = `<div class="pay-detail">${f('upiId', 'UPI ID', 'name@okbank')}<p class="muted small">You'll get a collect request in your UPI app. (Demo — no real charge is made.)</p></div>`;
    if (o.payMethod === 'card') detail = `<div class="pay-detail"><div class="form-grid">${f('cardNo', 'Card number', '1234 5678 9012 3456', 'inputmode="numeric" maxlength="19"')}${f('cardName', 'Name on card', 'As printed on card')}${f('cardExp', 'Expiry (MM/YY)', 'MM/YY', 'maxlength="5"')}${f('cardCvv', 'CVV', '•••', 'type="password" inputmode="numeric" maxlength="4"')}</div><p class="muted small">🔒 Card number and CVV are never saved. (Demo — no real charge is made.)</p></div>`;
    if (o.payMethod === 'netbanking') detail = `<div class="pay-detail"><label>Select your bank</label><select ${attr}="bank"><option value="">Choose a bank…</option>${API.BANKS.map(b => `<option ${o.bank === b ? 'selected' : ''}>${esc(b)}</option>`).join('')}</select></div>`;
    if (o.payMethod === 'cash') detail = `<div class="pay-detail"><p class="muted">No payment needed now. Pay at the workshop when you collect your vehicle — cash, card or UPI accepted.</p></div>`;
    return `<div class="pay-methods">${API.PAY_METHODS.map(m => `<button type="button" class="pay-opt ${o.payMethod === m.id ? 'active' : ''}" data-action="paymethod" data-target="${target}" data-m="${m.id}"><span class="pay-icon">${m.icon}</span><span><b>${m.name}</b><small>${m.hint}</small></span></button>`).join('')}</div>${detail}`;
  };
  const validatePay = o => {
    const m = o.payMethod;
    if (m === 'upi' && !/^[\w.\-]{2,}@[A-Za-z]{2,}$/.test(o.upiId.trim())) return 'Enter a valid UPI ID (e.g. name@okbank).';
    if (m === 'card') {
      const n = o.cardNo.replace(/\s+/g, '');
      if (!/^\d{16}$/.test(n)) return 'Enter a valid 16-digit card number.';
      if (o.cardName.trim().length < 2) return 'Enter the name on the card.';
      const x = o.cardExp.match(/^(\d{2})\/(\d{2})$/);
      if (!x || +x[1] < 1 || +x[1] > 12 || new Date(2000 + +x[2], +x[1], 1) <= new Date()) return 'Enter a valid, unexpired card expiry (MM/YY).';
      if (!/^\d{3,4}$/.test(o.cardCvv)) return 'Enter the card CVV.';
    }
    if (m === 'netbanking' && !o.bank) return 'Please choose your bank.';
    return '';
  };
  const payRef = o => o.payMethod === 'upi' ? o.upiId.trim() : o.payMethod === 'card' ? '•••• ' + o.cardNo.replace(/\s+/g, '').slice(-4) : o.payMethod === 'netbanking' ? o.bank : '';
  const payBadge = p => `<span class="badge pay-${(p.status || 'Unpaid').toLowerCase()}">${p.status === 'Unpaid' ? 'Pay at workshop' : p.status}</span>`;
  const billBox = b => {
    const p = b.payment || { method: 'cash', status: 'Unpaid' };
    return `<div class="review-block bill-pay"><h4>Payment</h4><p>${payLabel(p.method)} ${payBadge(p)}</p>
      ${p.status === 'Paid' || p.status === 'Refunded' ? `<p class="muted">Txn ID: <b>${esc(p.txnId)}</b>${p.ref ? ' · ' + esc(p.ref) : ''}<br>${fmtTime(p.paidAt)}</p>` : `<p class="muted">Amount due: <b>${inr(b.quote.total)}</b></p>`}${p.collectedBy ? `<p class="muted">Collected by <b>${esc(API.userName(p.collectedBy))}</b> — ${p.verified ? '✓ verified by admin' : '⏳ awaiting admin verification'}</p>` : ''}</div>`;
  };

  /* ---------- booking wizard ---------- */
  const STEPS = ['Vehicle', 'Services', 'Schedule', 'Review & Pay'];
  function vBook() {
    const d = state.draft;
    const bar = `<ol class="wizard">${STEPS.map((s, i) => `<li class="${i + 1 < d.step ? 'done' : i + 1 === d.step ? 'current' : ''}"><i>${i + 1 < d.step ? '✓' : i + 1}</i><span>${s}</span></li>`).join('')}</ol>`;
    let body = '';
    if (d.step === 1) body = `<h3>Tell us about your vehicle</h3>
      <div class="type-pick"><button type="button" class="type-btn ${d.vehicleType === 'car' ? 'active' : ''}" data-action="vtype" data-v="car">🚗<b>Car</b></button><button type="button" class="type-btn ${d.vehicleType === 'bike' ? 'active' : ''}" data-action="vtype" data-v="bike">🏍️<b>Bike</b></button></div>
      <div class="form-grid">
        <div><label>Make</label><input data-field="make" value="${esc(d.make)}" placeholder="${d.vehicleType === 'car' ? 'e.g. Hyundai' : 'e.g. Royal Enfield'}"></div>
        <div><label>Model</label><input data-field="model" value="${esc(d.model)}" placeholder="${d.vehicleType === 'car' ? 'e.g. Creta' : 'e.g. Classic 350'}"></div>
        <div><label>Registration number</label><input data-field="reg" value="${esc(d.reg)}" placeholder="TN 01 AB 1234"></div>
        <div><label>Odometer (km)</label><input data-field="odo" type="number" min="0" value="${esc(d.odo)}" placeholder="e.g. 24500"></div></div>`;
    if (d.step === 2) {
      const q = API.quote(d.vehicleType, d.services, false);
      body = `<h3>Choose services</h3><p class="muted">Prices shown for your ${d.vehicleType}. Select one or more.</p>
      <div class="svc-grid">${API.servicesFor(d.vehicleType).map(s => `<label class="svc ${d.services.includes(s.id) ? 'on' : ''}"><input type="checkbox" data-service="${s.id}" ${d.services.includes(s.id) ? 'checked' : ''}><span class="svc-icon">${s.icon}</span><span class="svc-info"><b>${esc(s.name)}</b><small>${esc(s.desc)}</small><em>~${s.hours} hr</em></span><span class="svc-price">${inr(s.price[d.vehicleType])}</span></label>`).join('')}</div>
      <div class="running-total">${d.services.length} selected · about ${q.hours} hr · <b>${inr(q.subtotal)}</b> before tax</div>`;
    }
    if (d.step === 3) {
      const slots = API.slotAvailability(d.date);
      body = `<h3>Pick a date & time</h3><div class="form-grid">
        <div><label>Preferred date</label><input type="date" data-field="date" data-rerender="1" min="${addDays(0)}" max="${addDays(60)}" value="${esc(d.date)}"></div></div>
        <label>Time slot</label><div class="slot-grid">${slots.map(s => `<button type="button" class="slot ${d.slot === s.slot ? 'active' : ''}" data-action="slot" data-s="${s.slot}" ${s.left ? '' : 'disabled'}>${slotLabel(s.slot)}<small>${s.left ? s.left + ' left' : 'Full'}</small></button>`).join('')}</div>
        <label class="check"><input type="checkbox" data-field="pickup" data-rerender="1" ${d.pickup ? 'checked' : ''}> 🚚 Pick-up & drop from my address (+${inr(API.PICKUP_FEE)})</label>
        ${d.pickup ? `<label>Pick-up address</label><textarea data-field="address" rows="2" placeholder="House no, street, area, city">${esc(d.address)}</textarea>` : ''}
        <label>Notes for the mechanic <small class="muted">(optional)</small></label><textarea data-field="notes" rows="2" placeholder="Strange noise, warning light, etc.">${esc(d.notes)}</textarea>`;
    }
    if (d.step === 4) {
      const q = API.quote(d.vehicleType, d.services, d.pickup);
      body = `<h3>Review & pay</h3><div class="review-grid">
        <div class="review-block"><h4>Vehicle</h4><p>${vehicleLine(d)}</p><p class="muted">${d.odo ? esc(d.odo) + ' km' : 'Odometer not given'}</p></div>
        <div class="review-block"><h4>Schedule</h4><p>📅 ${fmtDate(d.date)}</p><p>🕒 ${slotLabel(d.slot)}</p><p class="muted">${d.pickup ? '🚚 Pick-up: ' + esc(d.address) : '🏢 Drop at workshop'}</p></div></div>
        ${d.notes ? `<div class="review-block"><h4>Notes</h4><p>${esc(d.notes)}</p></div>` : ''}${priceBox(q, d.vehicleType, d.services)}
        <h3 class="pay-title">Choose payment method</h3>${payForm(d, 'data-field', 'draft')}
        <p class="muted small">${d.payMethod === 'cash' ? 'Pay ' + inr(q.total) + ' at the workshop when you collect your vehicle. ' : inr(q.total) + ' will be charged now. '}Final bill may change if extra work is found — we'll always ask before doing it.</p>`;
    }
    return `<div class="card wizard-card">${bar}<div id="wizError" class="error-msg"></div>${body}
      <div class="wizard-actions">${d.step > 1 ? '<button type="button" class="btn-ghost" data-action="back">← Back</button>' : '<span></span>'}
      ${d.step < 4 ? '<button type="button" class="btn-primary" data-action="next">Continue →</button>' : `<button type="button" class="btn-primary" data-action="confirm">${d.payMethod === 'cash' ? '✅ Confirm booking' : '🔒 Pay ' + inr(API.quote(d.vehicleType, d.services, d.pickup).total) + ' & confirm'}</button>`}</div></div>`;
  }
  const validate = d => {
    if (d.step === 1) {
      if (!d.make.trim() || !d.model.trim()) return 'Please enter the vehicle make and model.';
      if (!/^[A-Za-z0-9 -]{5,14}$/.test(d.reg.trim())) return 'Please enter a valid registration number.';
    }
    if (d.step === 2 && !d.services.length) return 'Select at least one service.';
    if (d.step === 3) {
      if (!d.date || d.date < addDays(0)) return 'Choose a valid date.';
      if (!d.slot) return 'Choose a time slot.';
      if (d.pickup && d.address.trim().length < 8) return 'Enter your pick-up address.';
    }
    if (d.step === 4) return validatePay(d);
    return '';
  };
  const wizErr = m => { const e = $('#wizError'); if (e) { e.textContent = m; e.style.display = m ? 'block' : 'none'; } };

  /* ---------- confirmation (replaces the old "bounce to index") ---------- */
  function vConfirmation() {
    const b = state.last; if (!b) return vBookings();
    return `<div class="card confirm-card">
      <div class="confirm-top"><div class="tick">✓</div><h2>Your service is booked!</h2><p>${b.payment.status === 'Paid' ? 'Payment received — thank you!' : 'Pay at the workshop when you collect your vehicle.'} Show this booking ID at the workshop.</p><div class="booking-id">${esc(b.id)}</div></div>
      <div class="review-grid">
        <div class="review-block"><h4>Vehicle</h4><p>${vehicleLine(b.vehicle)}</p></div>
        <div class="review-block"><h4>Appointment</h4><p>📅 ${fmtDate(b.date)} · 🕒 ${slotLabel(b.slot)}</p><p class="muted">${b.pickup ? '🚚 Pick-up: ' + esc(b.address) : '🏢 Drop at workshop'}</p></div>
        <div class="review-block"><h4>Status</h4>${badge(b.status)}<p class="muted">A mechanic will be assigned shortly.</p></div>
        <div class="review-block"><h4>Est. duration</h4><p>⏱️ about ${b.quote.hours} hours</p></div></div>
      ${priceBox(b.quote, b.vehicle.type, b.services)}${billBox(b)}${timeline(b)}
      <div class="wizard-actions"><button class="btn-ghost" data-action="nav" data-page="book" data-fresh="1">➕ Book another</button><button class="btn-primary" data-action="details" data-id="${b.id}">View booking details</button><button class="btn-ghost" data-action="nav" data-page="bookings">My bookings</button></div></div>`;
  }

  /* ---------- details modal ---------- */
  function showDetails(id) {
    const b = API.getBooking(id), u = state.user; if (!b) return;
    let actions = '';
    if (u.role === 'customer' && ['Pending', 'Confirmed'].includes(b.status)) actions = `<button class="btn-danger" data-action="cancel" data-id="${b.id}">Cancel booking</button>`;
    const unpaid = b.payment && b.payment.status === 'Unpaid' && b.status !== 'Cancelled';
    if (u.role === 'customer' && unpaid) actions += `<button class="btn-primary" data-action="paynow" data-id="${b.id}">💳 Pay ${inr(b.quote.total)} now</button>`;
    if (u.role === 'mechanic' && !b.mechanicId && b.status === 'Pending') actions += `<button class="btn-primary" data-action="accept" data-id="${b.id}">✋ Accept this job</button>`;
    if (u.role === 'mechanic' && b.mechanicId === u.id) {
      const i = API.STATUS_FLOW.indexOf(b.status), next = API.STATUS_FLOW[i + 1];
      if (next && b.status !== 'Cancelled') actions += `<button class="btn-primary" data-action="advance" data-id="${b.id}" data-next="${next}">Mark as “${next}” →</button>`;
    }
    const recvRow = `<div class="assign"><select id="recvSel">${API.PAY_METHODS.map(m => `<option value="${m.id}">${m.id === 'cash' ? '💵 Cash' : m.icon + ' ' + m.name}</option>`).join('')}</select><button class="btn-primary" data-action="recv" data-id="${b.id}">${u.role === 'mechanic' ? '✅ I received payment from customer' : 'Record payment received'}</button></div>`;
    if (u.role === 'mechanic' && b.mechanicId === u.id && unpaid) actions += recvRow;
    if (u.role === 'admin' && b.payment && b.payment.status === 'Paid' && b.payment.verified === false) actions += `<button class="btn-primary" data-action="verify" data-id="${b.id}">✓ Verify payment collected by ${esc(API.userName(b.payment.collectedBy))}</button>`;
    if (u.role === 'admin' && unpaid) actions += recvRow;
    if (u.role === 'admin' && !['Completed', 'Cancelled'].includes(b.status)) {
      actions += `<div class="assign"><select id="assignSel"><option value="">Unassigned</option>${API.mechanics().map(m => `<option value="${m.id}" ${m.id === b.mechanicId ? 'selected' : ''}>${esc(m.name)} — ${esc(m.skill || '')}</option>`).join('')}</select><button class="btn-primary" data-action="assign" data-id="${b.id}">Assign</button></div>
        <div class="assign"><select id="statusSel">${API.STATUS_FLOW.map(s => `<option ${s === b.status ? 'selected' : ''}>${s}</option>`).join('')}</select><button class="btn-ghost" data-action="setstatus" data-id="${b.id}">Update status</button></div>`;
    }
    openModal(`<div class="modal-head"><span class="eyebrow">BOOKING</span><h2>${esc(b.id)} ${badge(b.status)}</h2></div>${timeline(b)}
      <div class="review-grid"><div class="review-block"><h4>Vehicle</h4><p>${vehicleLine(b.vehicle)}</p><p class="muted">${b.vehicle.odo ? b.vehicle.odo + ' km' : ''}</p></div>
      <div class="review-block"><h4>Appointment</h4><p>📅 ${fmtDate(b.date)}</p><p>🕒 ${slotLabel(b.slot)}</p></div>
      <div class="review-block"><h4>Customer</h4><p>${esc(b.customerName)}</p><p class="muted">${esc(b.customerPhone)}</p></div>
      <div class="review-block"><h4>Mechanic</h4><p>${b.mechanicId ? esc(API.userName(b.mechanicId)) : '<em class="muted">Not assigned yet</em>'}</p></div></div>
      ${b.pickup ? `<div class="review-block"><h4>Pick-up address</h4><p>${esc(b.address)}</p></div>` : ''}${b.notes ? `<div class="review-block"><h4>Notes</h4><p>${esc(b.notes)}</p></div>` : ''}
      ${priceBox(b.quote, b.vehicle.type, b.services)}${billBox(b)}
      <h4 class="hist-title">Activity</h4><ul class="history">${b.history.slice().reverse().map(h => `<li><b>${esc(h.status)}</b> — ${esc(h.note)}<small>${fmtTime(h.at)}</small></li>`).join('')}</ul>
      <div class="modal-actions">${actions}<button class="btn-ghost" data-action="print">🖨️ Print bill</button></div>`);
  }

  function showPay(id) {
    const b = API.getBooking(id); if (!b) return;
    if (!state.payDraft || state.payDraft.id !== id) state.payDraft = { id, ...emptyPay() };
    openModal(`<div class="modal-head"><span class="eyebrow">PAYMENT</span><h2>Pay ${inr(b.quote.total)}</h2></div><p class="muted">Booking ${esc(b.id)} · ${vehicleLine(b.vehicle)}</p>
      <div id="payErr" class="error-msg"></div>${payForm(state.payDraft, 'data-pfield', 'pay')}
      <div class="modal-actions"><button class="btn-primary" data-action="payconfirm" data-id="${id}">🔒 Pay ${inr(b.quote.total)}</button><button class="btn-ghost" data-action="details" data-id="${id}">← Back</button></div>`);
  }

  /* ---------- events ---------- */
  const refreshAfter = (msg) => { closeModal(); render(); if (msg) toast(msg, 'ok'); };
  const guard = fn => { try { fn(); } catch (e) { toast(e.message, 'err'); } };

  document.addEventListener('input', e => {
    const t = e.target, d = state.draft;
    if (t.dataset.service && d) {
      const id = t.dataset.service;
      d.services = t.checked ? [...new Set([...d.services, id])] : d.services.filter(x => x !== id);
      render(); return;
    }
    if (t.dataset.pfield && state.payDraft) { state.payDraft[t.dataset.pfield] = t.value; return; }
    if (t.dataset.field && d) {
      d[t.dataset.field] = t.type === 'checkbox' ? t.checked : t.value;
      if (t.dataset.field === 'date') d.slot = '';
      if (t.dataset.rerender) render();
    }
  });

  document.addEventListener('click', e => {
    if (e.target.classList && e.target.classList.contains('modal-backdrop')) return closeModal();
    const nav = e.target.closest('[data-nav]');
    if (nav) { e.preventDefault(); return go(nav.dataset.nav); }
    const el = e.target.closest('[data-action]'); if (!el) return;
    const a = el.dataset.action, d = state.draft;
    guard(() => {
      switch (a) {
        case 'close-modal': closeModal(); break;
        case 'nav': if (el.dataset.fresh || el.dataset.page === 'book') state.draft = emptyDraft(); go(el.dataset.page); break;
        case 'filter': state.filter = el.dataset.f; render(); break;
        case 'vtype': if (d.vehicleType !== el.dataset.v) { d.vehicleType = el.dataset.v; d.services = []; } render(); break;
        case 'slot': d.slot = el.dataset.s; render(); break;
        case 'next': { const m = validate(d); if (m) return wizErr(m); d.step++; render(); window.scrollTo(0, 0); break; }
        case 'back': d.step--; render(); break;
        case 'confirm': {
          const m = validate({ ...d, step: 1 }) || validate({ ...d, step: 2 }) || validate({ ...d, step: 3 }) || validate({ ...d, step: 4 }); if (m) return wizErr(m);
          el.disabled = true; el.textContent = d.payMethod === 'cash' ? 'Booking…' : 'Processing payment…';
          try { state.last = API.createBooking(state.user, { ...d, payRef: payRef(d) }); } catch (err) { el.disabled = false; d.step = 3; d.slot = ''; render(); wizErr(err.message); return; }
          state.draft = null; toast('Booking ' + state.last.id + ' confirmed 🎉', 'ok'); go('confirmation'); break;
        }
        case 'paymethod': { const o = el.dataset.target === 'pay' ? state.payDraft : d; o.payMethod = el.dataset.m; if (el.dataset.target === 'pay') showPay(o.id); else render(); break; }
        case 'paynow': state.payDraft = null; showPay(el.dataset.id); break;
        case 'payconfirm': {
          const m = validatePay(state.payDraft), box = $('#payErr');
          if (m) { box.textContent = m; box.style.display = 'block'; return; }
          if (state.payDraft.payMethod === 'cash') { box.textContent = 'Choose an online payment method, or close this window to pay at the workshop.'; box.style.display = 'block'; return; }
          API.recordPayment(el.dataset.id, state.payDraft.payMethod, payRef(state.payDraft)); state.payDraft = null;
          refreshAfter('Payment successful 🎉'); showDetails(el.dataset.id); break;
        }
        case 'recv': { const mech = state.user.role === 'mechanic'; API.recordPayment(el.dataset.id, $('#recvSel').value, mech ? 'Collected by ' + state.user.name : 'Recorded by admin', mech ? state.user.id : null); refreshAfter(mech ? 'Payment recorded — admin will verify it.' : 'Payment recorded.'); showDetails(el.dataset.id); break; }
        case 'verify': API.verifyPayment(el.dataset.id); refreshAfter('Payment verified.'); showDetails(el.dataset.id); break;
        case 'accept': API.acceptJob(el.dataset.id, state.user.id); closeModal(); render(); toast('Job accepted — it is now in My Jobs.', 'ok'); break;
        case 'print': document.body.classList.add('printing'); window.print(); document.body.classList.remove('printing'); break;
        case 'details': showDetails(el.dataset.id); break;
        case 'cancel': if (confirm('Cancel this booking?')) { API.cancel(el.dataset.id); refreshAfter('Booking cancelled.'); } break;
        case 'advance': API.setStatus(el.dataset.id, el.dataset.next); refreshAfter('Status updated to ' + el.dataset.next + '.'); break;
        case 'assign': { const m = $('#assignSel').value; API.assignMechanic(el.dataset.id, m); refreshAfter(m ? 'Mechanic assigned.' : 'Mechanic unassigned.'); break; }
        case 'setstatus': API.setStatus(el.dataset.id, $('#statusSel').value); refreshAfter('Status updated.'); break;
      }
    });
  });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') closeModal(); });
  $('#menuToggle').addEventListener('click', () => $('#sidebar').classList.toggle('open'));
  document.querySelector('.btn-light').addEventListener('click', () => toast('Support: +91 44 5555 0100 · help@servicecenter.com'));
  document.querySelector('.icon-btn').addEventListener('click', () => {
    const u = state.user; if (!u) return;
    const l = [];
    if (u.role === 'admin') { const s = API.stats(u); if (s.toVerify) l.push(s.toVerify + ' payment(s) to verify'); if (s.pending) l.push(s.pending + ' booking(s) unassigned'); }
    if (u.role === 'mechanic') { const n = API.openJobs().length; if (n) l.push(n + ' open job(s) to accept'); }
    if (u.role === 'customer') { const n = API.stats(u).outstanding; if (n) l.push(inr(n) + ' payment due'); }
    toast(l.length ? l.join(' · ') : 'You are all caught up.');
  });

  /* ---------- boot: restore session so a refresh never kicks you back to login ---------- */
  fillDemo();
  const existing = API.currentUser();
  if (existing) { state.user = existing; const h = location.hash.slice(1); enterDashboard(TITLES[h] && h !== 'confirmation' && (h !== 'book' || existing.role === 'customer') && NAV[existing.role].some(n => n[0] === h) ? h : 'dashboard'); }
})();
