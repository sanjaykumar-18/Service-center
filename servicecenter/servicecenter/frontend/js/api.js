/* ServiceCenter — API client for the Python/FastAPI backend.
 *
 * Drop-in replacement for the old localStorage version (kept as api.local.js):
 * it exposes the same functions, so app.js needs no changes.
 * It uses synchronous XHR so the existing synchronous UI code keeps working — fine for this
 * project size. (If you later move to React/async code, switch `call` to fetch + await.)
 */
const API = (() => {
  const BASE = (window.SC_API_BASE || '') + '/api';   // same origin by default; set window.SC_API_BASE to point elsewhere
  const TOKEN = 'sc_token';
  const getToken = () => { try { return localStorage.getItem(TOKEN); } catch (e) { return null; } };
  const setToken = t => { try { t ? localStorage.setItem(TOKEN, t) : localStorage.removeItem(TOKEN); } catch (e) {} };

  function call(method, path, body) {
    const xhr = new XMLHttpRequest();
    try { xhr.open(method, BASE + path, false); } catch (e) { throw new Error('Cannot reach the server.'); }
    xhr.setRequestHeader('Content-Type', 'application/json');
    const t = getToken(); if (t) xhr.setRequestHeader('Authorization', 'Bearer ' + t);
    try { xhr.send(body ? JSON.stringify(body) : null); } catch (e) { throw new Error('Cannot reach the server. Is the backend running?'); }
    let data = {}; try { data = JSON.parse(xhr.responseText || '{}'); } catch (e) {}
    if (xhr.status === 401 && t) { setToken(null); setTimeout(() => location.reload(), 0); }   // expired login -> back to sign-in
    if (xhr.status >= 400 || xhr.status === 0) throw new Error(data.error || 'Request failed (' + xhr.status + ').');
    return data;
  }

  // Catalogue (services, slots, payment methods…) comes from the server once, at page load.
  const meta = call('GET', '/meta');
  const SERVICES = meta.services, SLOTS = meta.slots, STATUS_FLOW = meta.statusFlow, PAY_METHODS = meta.payMethods, BANKS = meta.banks;
  const PICKUP_FEE = meta.pickupFee, GST = meta.gst;

  const quote = (type, serviceIds, pickup) => {          // display-only; the server recalculates the real price on booking
    const items = serviceIds.map(id => SERVICES.find(s => s.id === id)).filter(Boolean);
    const subtotal = items.reduce((a, s) => a + s.price[type], 0), hours = items.reduce((a, s) => a + s.hours, 0);
    const pick = pickup ? PICKUP_FEE : 0, tax = Math.round((subtotal + pick) * GST);
    return { subtotal, pickup: pick, tax, total: subtotal + pick + tax, hours };
  };
  const methodName = id => (PAY_METHODS.find(m => m.id === id) || {}).name || id;

  let names = null;                                        // id -> name for staff
  const loadNames = () => { try { names = call('GET', '/users/names').names; } catch (e) { names = names || {}; } };

  return {
    SERVICES, SLOTS, STATUS_FLOW, PAY_METHODS, BANKS, PICKUP_FEE, GST, quote, methodName,
    servicesFor: type => SERVICES.filter(s => !s.only || s.only === type),

    demoUsers: role => { try { return call('GET', '/auth/demo-users?role=' + encodeURIComponent(role)).users; } catch (e) { return []; } },
    login(role, email, password) { const r = call('POST', '/auth/login', { role, email, password }); setToken(r.token); names = null; return r.user; },
    register(f) { const r = call('POST', '/auth/register', f); setToken(r.token); names = null; return r.user; },
    currentUser() { if (!getToken()) return null; try { return call('GET', '/auth/me').user; } catch (e) { return null; } },
    logout() { setToken(null); names = null; },
    mechanics: () => call('GET', '/mechanics').mechanics,
    userName(id) { if (!id) return '—'; if (!names || !(id in names)) loadNames(); return names[id] || '—'; },

    slotAvailability: date => call('GET', '/slots?date=' + encodeURIComponent(date)).slots,
    createBooking: (_user, draft) => {   // raw card and UPI inputs stay in the browser; only payRef is sent
      const { cardNo, cardName, cardExp, cardCvv, upiId, ...safe } = draft;
      return call('POST', '/bookings', safe).booking;
    },
    bookingsFor: () => call('GET', '/bookings').bookings,
    getBooking(id) { try { return call('GET', '/bookings/' + id).booking; } catch (e) { return null; } },
    openJobs: () => call('GET', '/bookings/open').bookings,
    acceptJob: id => call('POST', '/bookings/' + id + '/accept').booking,
    assignMechanic: (id, mechanicId) => call('POST', '/bookings/' + id + '/assign', { mechanicId }).booking,
    setStatus: (id, status, note) => call('POST', '/bookings/' + id + '/status', { status, note }).booking,
    cancel: id => call('POST', '/bookings/' + id + '/cancel').booking,
    recordPayment: (id, method, ref) => call('POST', '/bookings/' + id + '/payment', { method, ref }).booking, // server decides customer / mechanic / admin from the login
    verifyPayment: id => call('POST', '/bookings/' + id + '/payment/verify').booking,
    stats: () => call('GET', '/bookings/stats')
  };
})();
