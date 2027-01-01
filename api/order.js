// POST /api/order (Vercel function): checks a store order, emails it to ESMI and, when every price is known,
// opens a PayMongo checkout for GCash, Maya or card. Prices always come from the catalog here, never from the browser.
//
// Settings (Vercel > Project > Settings > Environment Variables; never in the code):
//   SMTP_PASSWORD         needed: the password of the info@eboatsystem.com mailbox at Hostinger, which sends the order email
//   PAYMONGO_SECRET_KEY   optional: switches on online payment (paymongo.com)
const crypto = require('crypto');
const nodemailer = require('nodemailer');
const catalog = require('../Fichiers/store-catalog.json');

const MAILBOX = 'info@eboatsystem.com';                                  // signs in and sends
const ORDERS_TO = ['info@eboatsystem.com', 'support@eboatsystem.com'];   // both get every order

const METHODS = { gcash: 'GCash', paymaya: 'Maya', card: 'Card' };
const LIMIT = 20000;
const isPrice = v => typeof v === 'number' && Number.isFinite(v) && v > 0;
const peso = v => 'PHP ' + v.toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function reply(res, status, body) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(body));
}

async function readBody(req) {
  if (req.body !== undefined) return typeof req.body === 'object' && !Buffer.isBuffer(req.body) ? req.body : JSON.parse(String(req.body));
  const chunks = []; let size = 0;
  for await (const c of req) { size += c.length; if (size > LIMIT) throw new Error('too large'); chunks.push(c); }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

// one line of text, control characters removed
const line = (v, max) => String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, max);

function check(body) {
  if (!body || typeof body !== 'object' || !Array.isArray(body.items)) return { error: 'bad_request' };
  const c = body.customer && typeof body.customer === 'object' ? body.customer : {};
  const customer = {
    name: line(c.name, 100), email: line(c.email, 150), phone: line(c.phone, 40), address: line(c.address, 250),
    city: line(c.city, 120), boat: line(c.boat, 120),
    notes: String(c.notes == null ? '' : c.notes).replace(/[\u0000-\u0009\u000b-\u001f\u007f]+/g, ' ').trim().slice(0, 1500),
  };
  const fields = [];
  if (customer.name.length < 2) fields.push('name');
  if (!/^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$/.test(customer.email)) fields.push('email');
  if (customer.phone.replace(/\D/g, '').length < 7) fields.push('phone');
  if (customer.address.length < 4) fields.push('address');
  if (customer.city.length < 2) fields.push('city');
  if (!Object.hasOwn(METHODS, body.method)) fields.push('method');
  if (body.consent !== true) fields.push('consent');

  const lines = new Map();
  for (const i of body.items.slice(0, 50)) {
    const item = i && catalog.items.find(p => p.id === i.id);
    if (!item || !Number.isInteger(i.qty) || i.qty < 1 || i.qty > 99 || lines.has(item.id)) return { error: 'bad_items' };
    lines.set(item.id, { item, qty: i.qty });
  }
  if (!lines.size) return { error: 'empty_cart' };
  if (fields.length) return { error: 'missing_fields', fields };
  return { customer, method: body.method, lines: [...lines.values()] };
}

function totals(lines) {
  const needsDelivery = lines.some(l => l.item.group === 'parts');
  const priced = lines.every(l => isPrice(l.item.price));
  const delivery = needsDelivery ? catalog.deliveryFee : 0;
  const final = priced && typeof delivery === 'number' && delivery >= 0;
  const subtotal = priced ? lines.reduce((s, l) => s + l.item.price * l.qty, 0) : null;
  return { subtotal, delivery: typeof delivery === 'number' ? delivery : null, total: final ? subtotal + delivery : null };
}

function emailText(ref, o, t, payOnline) {
  const c = o.customer;
  return [
    `New order from the ESMI store: ${ref}`, '',
    ...o.lines.map(l => `${l.qty} x ${l.item.name}: ${isPrice(l.item.price) ? peso(l.item.price * l.qty) : 'price on request'}`), '',
    `Subtotal: ${t.subtotal == null ? 'to be confirmed' : peso(t.subtotal)}`,
    `Delivery: ${t.delivery == null ? 'to be confirmed' : peso(t.delivery)}`,
    `Total: ${t.total == null ? 'to be confirmed' : peso(t.total)}`,
    `Payment: ${METHODS[o.method]}`, '',
    `Name: ${c.name}`, `Email: ${c.email}`, `Mobile: ${c.phone}`, `Address: ${c.address}, ${c.city}`, `Boat: ${c.boat || 'not given'}`,
    `Notes: ${c.notes || 'none'}`, '',
    payOnline
      ? 'The buyer was sent to PayMongo to pay. Check in your PayMongo dashboard that the payment arrived before you ship.'
      : 'Nothing has been paid. Reply to this email to confirm the price and delivery, and to send the payment details.',
  ].join('\n');
}

async function sendMail(password, ref, order, text) {
  const mail = nodemailer.createTransport({
    host: 'smtp.hostinger.com', port: 465, secure: true, auth: { user: MAILBOX, pass: password },
    connectionTimeout: 8000, greetingTimeout: 8000, socketTimeout: 12000,
  });
  const c = order.customer;
  const sent = await mail.sendMail({
    from: { name: 'ESMI Store', address: MAILBOX }, to: ORDERS_TO, replyTo: { name: c.name, address: c.email },
    subject: `Store order ${ref} from ${c.name}`, text,
  });
  // one mailbox refusing is not a lost order as long as the other accepted it
  if (sent.rejected?.length) console.error(`order ${ref} refused by`, sent.rejected.join(', '));
}

async function post(url, headers, body) {
  const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body), signal: AbortSignal.timeout(9000) });
  const text = await r.text();
  if (!r.ok) throw new Error(`${new URL(url).host} answered ${r.status}: ${text.slice(0, 300)}`);
  return JSON.parse(text);
}

async function openPayment(ref, o, t, site, secret) {
  const c = o.customer;
  const line_items = o.lines.map(l => ({ name: l.item.name, quantity: l.qty, amount: Math.round(l.item.price * 100), currency: 'PHP' }));
  if (t.delivery > 0) line_items.push({ name: 'Delivery', quantity: 1, amount: Math.round(t.delivery * 100), currency: 'PHP' });
  const session = await post('https://api.paymongo.com/v1/checkout_sessions',
    { Authorization: 'Basic ' + Buffer.from(secret + ':').toString('base64') },
    { data: { attributes: {
      line_items, payment_method_types: [o.method], reference_number: ref, description: `ESMI store order ${ref}`, send_email_receipt: true,
      billing: { name: c.name, email: c.email, phone: c.phone },
      success_url: `${site}/checkout.html?paid=${ref}`, cancel_url: `${site}/checkout.html?unpaid=${ref}`,
    } } });
  const url = session?.data?.attributes?.checkout_url;
  if (typeof url !== 'string' || !url.startsWith('https://')) throw new Error('PayMongo sent no checkout address');
  return url;
}

module.exports = async (req, res) => {
  if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); return reply(res, 405, { error: 'method_not_allowed' }); }
  const host = req.headers['x-forwarded-host'] || req.headers.host;
  const origin = req.headers.origin;
  let sameSite = false;
  try { sameSite = !!origin && new URL(origin).host === host; } catch {}
  if (!sameSite) return reply(res, 403, { error: 'wrong_site' });

  let body;
  try { body = await readBody(req); } catch { return reply(res, 400, { error: 'bad_request' }); }
  if (body && body.website) return reply(res, 400, { error: 'bad_request' });   // hidden field only robots fill in
  const order = check(body);
  if (order.error) return reply(res, 400, order);

  const { SMTP_PASSWORD, PAYMONGO_SECRET_KEY } = process.env;
  if (!SMTP_PASSWORD) return reply(res, 503, { error: 'email_not_set_up' });

  const t = totals(order.lines);
  const day = new Date(Date.now() + 8 * 3600e3).toISOString().slice(2, 10).replace(/-/g, '');   // date in Manila
  const ref = `ESMI-${day}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  const payOnline = !!PAYMONGO_SECRET_KEY && t.total != null;

  // the email goes first, so nobody can pay for an order ESMI does not know about
  try { await sendMail(SMTP_PASSWORD, ref, order, emailText(ref, order, t, payOnline)); }
  catch (e) { console.error('order email failed:', e.message); return reply(res, 502, { error: 'email_failed' }); }

  let payUrl = null;
  if (payOnline) {
    const proto = req.headers['x-forwarded-proto'] || 'http';
    try { payUrl = await openPayment(ref, order, t, `${proto}://${host}`, PAYMONGO_SECRET_KEY); }
    catch (e) { console.error(`payment for ${ref} failed to open:`, e.message); }
  }
  return reply(res, 200, { ref, payUrl });
};
