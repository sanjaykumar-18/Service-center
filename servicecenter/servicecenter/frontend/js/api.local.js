/* ServiceCenter — local data layer (localStorage). Swap these functions for real fetch() calls later. */
const API = (() => {
  const KEY = 'sc_db_v3';
  const SESSION = 'sc_session';

  const SERVICES = [
    { id: 'oil',   icon: '🛢️', name: 'Oil & Filter Change', desc: 'Engine oil, oil filter and top-up of fluids.', hours: 1,   price: { car: 1800, bike: 650 } },
    { id: 'gen',   icon: '🔧', name: 'General Service',     desc: '40-point inspection, cleaning and adjustments.', hours: 3,   price: { car: 3500, bike: 1200 } },
    { id: 'brake', icon: '🛑', name: 'Brake Service',       desc: 'Pads/shoes check, disc skimming, brake fluid.', hours: 2,   price: { car: 2800, bike: 900 } },
    { id: 'tyre',  icon: '🛞', name: 'Tyre & Alignment',    desc: 'Rotation, balancing, wheel alignment.',        hours: 1.5, price: { car: 1500, bike: 500 } },
    { id: 'batt',  icon: '🔋', name: 'Battery Check/Replace', desc: 'Load test and replacement if required.',     hours: 1,   price: { car: 1200, bike: 450 } },
    { id: 'ac',    icon: '❄️', name: 'AC Service',          desc: 'Gas top-up, filter and vent cleaning.',        hours: 2,   price: { car: 2400, bike: 0 }, only: 'car' },
    { id: 'chain', icon: '⛓️', name: 'Chain & Sprocket Kit', desc: 'Chain lube, adjustment or kit replacement.',  hours: 1,   price: { car: 0, bike: 750 }, only: 'bike' },
    { id: 'wash',  icon: '✨', name: 'Wash & Detailing',    desc: 'Foam wash, interior vacuum, polish.',          hours: 2,   price: { car: 1400, bike: 500 } }
  ];
  const PAY_METHODS = [
    { id: 'upi',        icon: '📱', name: 'UPI',               hint: 'GPay, PhonePe, Paytm, BHIM' },
    { id: 'card',       icon: '💳', name: 'Credit / Debit Card', hint: 'Visa, Mastercard, RuPay' },
    { id: 'netbanking', icon: '🏦', name: 'Net Banking',       hint: 'All major Indian banks' },
    { id: 'cash',       icon: '💵', name: 'Pay at workshop',   hint: 'Cash / card / UPI on delivery' }
  ];
  const BANKS = ['State Bank of India', 'HDFC Bank', 'ICICI Bank', 'Axis Bank', 'Kotak Mahindra Bank', 'Indian Bank', 'Canara Bank', 'Bank of Baroda'];
  const SLOTS = ['09:00','10:00','11:00','12:00','14:00','15:00','16:00','17:00'];
  const STATUS_FLOW = ['Pending', 'Confirmed', 'In Progress', 'Ready', 'Completed'];
  const SLOT_CAPACITY = 2, PICKUP_FEE = 299, GST = 0.18;

  const seed = () => ({
    seq: 1003,
    users: [
      { id: 'u1', role: 'admin',    name: 'Admin',        email: 'admin@servicecenter.com',  password: 'admin123',    phone: '+91 90000 00001' },
      { id: 'u2', role: 'customer', name: 'Arun Kumar',   email: 'arun@example.com',         password: 'customer123', phone: '+91 98765 43210' },
      { id: 'u3', role: 'customer', name: 'Meena Raj',    email: 'meena@example.com',        password: 'customer123', phone: '+91 98450 11122' },
      { id: 'u4', role: 'mechanic', name: 'Priya Natarajan', email: 'priya@servicecenter.local', password: 'mechanic123', phone: '+91 90000 00004', skill: 'Engine & Electrical' },
      { id: 'u5', role: 'mechanic', name: 'Ravi Shankar', email: 'ravi@servicecenter.local', password: 'mechanic123', phone: '+91 90000 00005', skill: 'Two-wheelers' }
    ],
    bookings: []
  });

  let db = null;
  const load = () => {
    if (db) return db;
    try { db = JSON.parse(localStorage.getItem(KEY)); } catch (e) { db = null; }
    if (!db) { db = seed(); save(); }
    return db;
  };
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(db)); } catch (e) {} };
  const clone = o => JSON.parse(JSON.stringify(o));
  const now = () => new Date().toISOString();
  const fail = msg => { throw new Error(msg); };

  const methodName = id => (PAY_METHODS.find(m => m.id === id) || {}).name || id;
  const txnId = () => 'TXN' + Date.now().toString().slice(-8) + Math.floor(Math.random() * 90 + 10);

  const quote = (type, serviceIds, pickup) => {
    const items = serviceIds.map(id => SERVICES.find(s => s.id === id)).filter(Boolean);
    const subtotal = items.reduce((a, s) => a + s.price[type], 0);
    const hours = items.reduce((a, s) => a + s.hours, 0);
    const pick = pickup ? PICKUP_FEE : 0;
    const tax = Math.round((subtotal + pick) * GST);
    return { subtotal, pickup: pick, tax, total: subtotal + pick + tax, hours };
  };

  return {
    SERVICES, SLOTS, PAY_METHODS, BANKS, STATUS_FLOW, PICKUP_FEE, GST, quote,
    servicesFor: type => SERVICES.filter(s => !s.only || s.only === type),

    demoUsers: role => clone(load().users.filter(u => u.role === role)),

    login(role, email, password) {
      const u = load().users.find(x => x.role === role && x.email.toLowerCase() === email.trim().toLowerCase());
      if (!u || u.password !== password) fail('Invalid email or password for this role.');
      localStorage.setItem(SESSION, u.id);
      return clone(u);
    },
    register({ name, email, phone, password }) {
      const d = load();
      if (!name || !name.trim()) fail('Please enter your full name.');
      if (d.users.some(u => u.email.toLowerCase() === email.trim().toLowerCase())) fail('An account with this email already exists.');
      const u = { id: 'u' + Date.now(), role: 'customer', name: name.trim(), email: email.trim(), phone: (phone || '').trim(), password };
      d.users.push(u); save();
      localStorage.setItem(SESSION, u.id);
      return clone(u);
    },
    currentUser() {
      const id = localStorage.getItem(SESSION);
      const u = id && load().users.find(x => x.id === id);
      return u ? clone(u) : null;
    },
    logout() { localStorage.removeItem(SESSION); },
    mechanics: () => clone(load().users.filter(u => u.role === 'mechanic')),
    userName: id => (load().users.find(u => u.id === id) || {}).name || '—',

    slotAvailability(date) {
      const taken = {};
      load().bookings.forEach(b => {
        if (b.date === date && b.status !== 'Cancelled') taken[b.slot] = (taken[b.slot] || 0) + 1;
      });
      return SLOTS.map(s => ({ slot: s, left: Math.max(0, SLOT_CAPACITY - (taken[s] || 0)) }));
    },

    createBooking(user, draft) {
      const d = load();
      if (!draft.services.length) fail('Select at least one service.');
      const avail = this.slotAvailability(draft.date).find(s => s.slot === draft.slot);
      if (!avail || avail.left < 1) fail('That time slot was just taken. Please choose another.');
      const b = {
        id: 'SC-' + (++d.seq),
        customerId: user.id, customerName: user.name, customerPhone: user.phone || '',
        vehicle: { type: draft.vehicleType, make: draft.make.trim(), model: draft.model.trim(), reg: draft.reg.trim().toUpperCase(), odo: Number(draft.odo) || 0 },
        services: draft.services.slice(), date: draft.date, slot: draft.slot,
        pickup: !!draft.pickup, address: draft.pickup ? draft.address.trim() : '', notes: (draft.notes || '').trim(),
        quote: quote(draft.vehicleType, draft.services, draft.pickup),
        status: 'Pending', mechanicId: null, createdAt: now(),
        payment: { method: 'cash', status: 'Unpaid' },
        history: [{ status: 'Pending', at: now(), note: 'Booking received' }]
      };
      const pm = draft.payMethod || 'cash';
      if (pm !== 'cash') {
        b.payment = { method: pm, status: 'Paid', txnId: txnId(), paidAt: now(), ref: draft.payRef || '' };
        b.history.push({ status: 'Pending', at: now(), note: 'Payment of ₹' + b.quote.total.toLocaleString('en-IN') + ' received via ' + methodName(pm) });
      } else {
        b.payment.method = 'cash';
      }
      d.bookings.unshift(b); save();
      return clone(b);
    },
    bookingsFor(user) {
      const all = load().bookings;
      const list = user.role === 'admin' ? all
        : user.role === 'mechanic' ? all.filter(b => b.mechanicId === user.id)
        : all.filter(b => b.customerId === user.id);
      return clone(list);
    },
    getBooking: id => clone(load().bookings.find(b => b.id === id)),

    _mutate(id, fn) {
      const b = load().bookings.find(x => x.id === id);
      if (!b) fail('Booking not found.');
      fn(b); save(); return clone(b);
    },
    assignMechanic(id, mechId) {
      return this._mutate(id, b => {
        if (['Cancelled', 'Completed'].includes(b.status)) fail('This booking can no longer be changed.');
        b.mechanicId = mechId || null;
        if (mechId && b.status === 'Pending') {
          b.status = 'Confirmed';
          b.history.push({ status: 'Confirmed', at: now(), note: 'Assigned to ' + this.userName(mechId) });
        } else if (mechId) {
          b.history.push({ status: b.status, at: now(), note: 'Reassigned to ' + this.userName(mechId) });
        }
      });
    },
    setStatus(id, status, note) {
      return this._mutate(id, b => {
        if (b.status === 'Cancelled') fail('Cancelled bookings cannot be updated.');
        b.status = status;
        b.history.push({ status, at: now(), note: note || 'Status updated to ' + status });
      });
    },
    cancel(id) {
      return this._mutate(id, b => {
        if (!['Pending', 'Confirmed'].includes(b.status)) fail('Work has started — please contact support to cancel.');
        b.status = 'Cancelled';
        b.history.push({ status: 'Cancelled', at: now(), note: 'Cancelled by customer' });
        if (b.payment.status === 'Paid') {
          b.payment.status = 'Refunded';
          b.history.push({ status: 'Cancelled', at: now(), note: 'Refund of ₹' + b.quote.total.toLocaleString('en-IN') + ' initiated to ' + methodName(b.payment.method) + ' (3–5 working days)' });
        }
      });
    },
    recordPayment(id, method, ref, collectorId) {
      return this._mutate(id, b => {
        if (b.status === 'Cancelled') fail('This booking is cancelled.');
        if (b.payment.status === 'Paid') fail('This booking is already paid.');
        if (collectorId && b.mechanicId !== collectorId) fail('You can only record payment for your own jobs.');
        method = method || 'cash';
        b.payment = { method, status: 'Paid', txnId: txnId(), paidAt: now(), ref: ref || '', collectedBy: collectorId || null, verified: !collectorId };
        b.history.push({ status: b.status, at: now(), note: 'Payment of ₹' + b.quote.total.toLocaleString('en-IN') + ' received via ' + methodName(method) + (collectorId ? ' — collected by ' + this.userName(collectorId) + ' (awaiting admin verification)' : '') });
      });
    },
    verifyPayment(id) {
      return this._mutate(id, b => {
        if (b.payment.status !== 'Paid') fail('No payment to verify.');
        b.payment.verified = true;
        b.history.push({ status: b.status, at: now(), note: 'Payment verified by admin' });
      });
    },
    openJobs() {
      return clone(load().bookings.filter(b => b.status === 'Pending' && !b.mechanicId));
    },
    acceptJob(id, mechId) {
      return this._mutate(id, b => {
        if (b.mechanicId || b.status !== 'Pending') fail('Sorry, this job was already taken.');
        b.mechanicId = mechId; b.status = 'Confirmed';
        b.history.push({ status: 'Confirmed', at: now(), note: 'Accepted by ' + this.userName(mechId) });
      });
    },
    methodName,
    stats(user) {
      const list = this.bookingsFor(user);
      const count = s => list.filter(b => b.status === s).length;
      return {
        total: list.length, pending: count('Pending'), confirmed: count('Confirmed'),
        active: count('In Progress') + count('Ready'), completed: count('Completed'), cancelled: count('Cancelled'),
        toVerify: list.filter(b => b.payment && b.payment.status === 'Paid' && b.payment.verified === false).length,
        collected: list.filter(b => b.payment && b.payment.status === 'Paid').reduce((a, b) => a + b.quote.total, 0),
        outstanding: list.filter(b => b.payment && b.payment.status === 'Unpaid' && b.status !== 'Cancelled').reduce((a, b) => a + b.quote.total, 0),
        revenue: list.filter(b => b.status === 'Completed').reduce((a, b) => a + b.quote.total, 0),
        pipeline: list.filter(b => !['Completed', 'Cancelled'].includes(b.status)).reduce((a, b) => a + b.quote.total, 0)
      };
    }
  };
})();
