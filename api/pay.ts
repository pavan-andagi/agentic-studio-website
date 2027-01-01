/*
 * GET  /api/pay                                   may I pay, and with which card?
 * POST /api/pay {"do": "card"}                    a page of Stripe to add a card
 * POST /api/pay {"do": "charge", "dollars": 5, "once": "..."}   charge it
 * POST /api/pay {"do": "remove"}                  forget the card
 *
 * The card number never comes here. It is typed on a page of Stripe, and this
 * function only knows the last four digits.
 *
 * What counts as paid is what Stripe says has arrived, never what a browser
 * says. Each GET also looks for payments that are not in the balance yet, for
 * instance because the page was closed too early, and for money that went
 * back. The database takes each payment once.
 *
 * Two secrets, both set on Vercel, for Production only:
 *   STRIPE_KEY  from Stripe (Developers > API keys). One that starts with
 *               sk_test_ or rk_test_ is for trying: no real money moves.
 *   PAY_KEY     from Supabase: select public.new_pay_key();
 */

/* The same two public values as in src/studio.ts. */
const SUPABASE = 'https://amkyysfacbxcfpuwnsoo.supabase.co';
const KEY = 'sb_publishable_eLjNAEhRon0RNQqtUQHluA_XNm6ld14';
const STRIPE = 'https://api.stripe.com';

/** Charged in steps of this many dollars, and never more at once. */
const STEP = 5;
const MOST = 100;

/** An answer that no browser or server on the way keeps. */
function answer(status: number, body: object) {
  return Response.json(body, {
    status,
    headers: { 'Cache-Control': 'private, no-store' },
  });
}

/** What Stripe says when it says no. */
class No extends Error {
  constructor(
    readonly status: number,
    readonly type: string,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

/* The parts of Stripe's answers that are used here. */
interface Payment {
  id: string;
  status: string;
  amount_received: number;
  currency: string;
  livemode: boolean;
  metadata: Record<string, string>;
  next_action?: { redirect_to_url?: { url?: string } } | null;
  latest_charge?: { amount_refunded: number; disputed: boolean } | null;
}
interface Card {
  id: string;
  card: { brand: string; last4: string; exp_month: number; exp_year: number };
}

/** Asks Stripe. `once` makes sure that asking twice does it only once. */
async function stripe<T>(
  path: string,
  send?: Record<string, string>,
  once?: string,
): Promise<T> {
  const r = await fetch(`${STRIPE}/v1/${path}`, {
    method: send ? 'POST' : 'GET',
    headers: {
      Authorization: `Bearer ${process.env.STRIPE_KEY}`,
      'Stripe-Version': '2024-06-20',
      ...(send ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}),
      ...(once ? { 'Idempotency-Key': once } : {}),
    },
    ...(send ? { body: new URLSearchParams(send).toString() } : {}),
  });
  const d = await r.json();
  if (!r.ok) {
    const e = d.error || {};
    throw new No(r.status, e.type || '', e.code || '', e.message || '');
  }
  return d;
}

/** Calls a function in the database, as somebody or as this website. */
async function database(name: string, body: object, who?: string) {
  const r = await fetch(`${SUPABASE}/rest/v1/rpc/${name}`, {
    method: 'POST',
    headers: {
      apikey: KEY,
      'Content-Type': 'application/json',
      ...(who ? { Authorization: who } : {}),
    },
    body: JSON.stringify(body),
  });
  if (!r.ok) throw new Error(`database ${name}: ${r.status}`);
  return r.json();
}

/** Who is asking, may they pay, and what does Stripe call them? */
async function open(request: Request) {
  const { STRIPE_KEY, PAY_KEY } = process.env;
  if (!STRIPE_KEY || !PAY_KEY) return answer(200, { open: false });
  const who = request.headers.get('authorization') || '';
  if (!/^Bearer [\w.-]+$/.test(who))
    return answer(401, { error: 'Sign in first.' });
  const u = await fetch(`${SUPABASE}/auth/v1/user`, {
    headers: { apikey: KEY, Authorization: who },
  });
  if (!u.ok) return answer(401, { error: 'Sign in again.' });
  const { id, email } = (await u.json()) as { id: string; email?: string };
  const live = /^[a-z]+_live_/.test(STRIPE_KEY);
  const p = await database('payer', {
    k: PAY_KEY,
    person: id,
    is_live: live,
    cust: null,
  });
  if (!p) {
    console.error('pay: PAY_KEY is not the one in the database');
    return answer(200, { open: false });
  }
  if (!p.open) return answer(200, { open: false });
  return { id, email, live, customer: p.customer as string | null, PAY_KEY };
}
type Payer = Exclude<Awaited<ReturnType<typeof open>>, Response>;

/** The card that is used: the one added last. */
async function card(o: Payer) {
  if (!o.customer) return null;
  const r = await stripe<{ data: Card[] }>(
    `payment_methods?customer=${o.customer}&type=card&limit=1`,
  );
  return r.data[0] || null;
}

/** Puts one payment into the balance, if it has arrived. */
async function book(o: Payer, p: Payment) {
  if (
    p.status !== 'succeeded' ||
    p.currency !== 'usd' ||
    p.metadata.owner !== o.id ||
    p.livemode !== o.live
  )
    return false;
  const c = p.latest_charge;
  /* A payment the bank is asked to take back counts as taken back. */
  const back = !c ? 0 : c.disputed ? p.amount_received : c.amount_refunded;
  return database('paid', {
    k: o.PAY_KEY,
    person: o.id,
    is_live: o.live,
    payment: p.id,
    usd: p.amount_received / 100,
    back: back / 100,
  });
}

/** For the log on Vercel. A card that was refused is said as Stripe says it. */
function refused(e: unknown) {
  if (e instanceof No && e.type === 'card_error')
    return answer(402, {
      error: e.message || 'The card was refused.',
    });
  console.error('pay', e);
  return answer(502, {
    error: 'The payment did not go through. Nothing was charged twice.',
  });
}

export async function GET(request: Request) {
  try {
    const o = await open(request);
    if (o instanceof Response) return o;
    if (o.customer) {
      const r = await stripe<{ data: Payment[] }>(
        `payment_intents?customer=${o.customer}&limit=20` +
          '&expand[]=data.latest_charge',
      );
      for (const p of r.data) await book(o, p);
    }
    const c = await card(o);
    return answer(200, {
      open: true,
      live: o.live,
      step: STEP,
      most: MOST,
      card: c && { brand: c.card.brand, last4: c.card.last4 },
    });
  } catch (e) {
    return refused(e);
  }
}

export async function POST(request: Request) {
  try {
    const o = await open(request);
    if (o instanceof Response)
      return o.status === 200
        ? answer(403, { error: 'Paying by card is not open yet.' })
        : o;
    const ask = (await request.json().catch(() => ({}))) as {
      do?: string;
      dollars?: number;
      once?: string;
    };
    const home = new URL(request.url).origin + '/studio#money';

    if (ask.do === 'card') {
      if (!o.customer) {
        const made = await stripe<{ id: string }>(
          'customers',
          {
            'metadata[owner]': o.id,
            ...(o.email ? { email: o.email } : {}),
          },
          `customer-${o.id}`,
        );
        const p = await database('payer', {
          k: o.PAY_KEY,
          person: o.id,
          is_live: o.live,
          cust: made.id,
        });
        o.customer = p.customer;
      }
      const s = await stripe<{ url: string }>('checkout/sessions', {
        mode: 'setup',
        currency: 'usd',
        customer: o.customer!,
        'payment_method_types[0]': 'card',
        success_url: home,
        cancel_url: home,
      });
      return answer(200, { go: s.url });
    }

    const c = await card(o);
    if (ask.do === 'remove') {
      /* All of them, also older ones that are not shown. */
      for (let x = c; x; x = await card(o))
        await stripe(`payment_methods/${x.id}/detach`, {});
      return answer(200, { done: true });
    }

    if (ask.do === 'charge') {
      const n = ask.dollars || 0;
      if (!Number.isInteger(n / STEP) || n < STEP || n > MOST)
        return answer(400, { error: 'This amount is not possible.' });
      if (!/^[\w-]{16,64}$/.test(ask.once || ''))
        return answer(400, { error: 'Reload the page and try again.' });
      if (!c) return answer(409, { error: 'Add a card first.' });
      const p = await stripe<Payment>(
        'payment_intents',
        {
          amount: String(n * 100),
          currency: 'usd',
          customer: o.customer!,
          payment_method: c.id,
          'payment_method_types[0]': 'card',
          confirm: 'true',
          return_url: home,
          description: `Agentic Studio, $${n} balance`,
          'metadata[owner]': o.id,
          ...(o.email ? { receipt_email: o.email } : {}),
        },
        `charge-${o.id}-${ask.once}`,
      );
      if (await book(o, { ...p, latest_charge: null }))
        return answer(200, { done: true });
      /* The bank wants to see its customer first. */
      const go = p.next_action?.redirect_to_url?.url;
      if (go) return answer(200, { go });
      return answer(202, {
        error:
          p.status === 'processing'
            ? 'The bank is still working on it. Your balance follows by itself.'
            : 'The card was not charged. Try another one.',
      });
    }
    return answer(400, { error: 'This is not possible.' });
  } catch (e) {
    return refused(e);
  }
}
