// 高鐵訂票 (Jay 2026-11-10: TDX's 高鐵訂票導訂 approved; 臺鐵's pending): a
// 高鐵 ride's button opens 高鐵's own booking, the ride filled in, the link
// asked of the proxy at the tap.
import test from 'node:test';
import assert from 'node:assert/strict';

const answer = body => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });

async function allowBooking() {
  const api = await import('../public/lib/api.mjs');
  const was = globalThis.fetch;
  api.useSession({ ensureToken: async () => 'tok' });
  globalThis.fetch = async () => answer({ hsr: true, tra: true });
  try {
    await (await import('../public/lib/book.mjs')).checkBooking();
  } finally {
    api.useSession(null);
    globalThis.fetch = was;
  }
}

test('高鐵訂票: only a 高鐵 ride with its number still to come; its app’s link and its website’s, asked together at the tap', async () => {
  await allowBooking();
  const api = await import('../public/lib/api.mjs');
  const { canBook, bookHtml, bookWays } = await import('../public/lib/book.mjs');
  const dep = Date.now() + 3_600_000;
  assert.equal(canBook({ mode: 'hsr', dep, train: { no: '123' } }), true);
  // (臺鐵's approved 11-26: its rides too, said as 台鐵訂票, the railway in its data.)
  assert.equal(canBook({ mode: 'tra', dep, train: { no: '1831' } }), true);
  assert.match(bookHtml({ mode: 'tra', from: { name: '竹東' }, to: { name: '新竹' }, dep, train: { no: '1831' } }), /台鐵訂票/);
  assert.match(bookHtml({ mode: 'tra', from: { name: '竹東' }, to: { name: '新竹' }, dep, train: { no: '1831' } }), /&#34;sys&#34;:&#34;tra&#34;/);
  assert.equal(canBook({ mode: 'hsr', dep }), false, 'no number: nothing to fill in');
  assert.equal(canBook({ mode: 'hsr', dep: Date.now() - 600_000, train: { no: '123' } }), false, 'gone');
  assert.match(bookHtml({ from: { name: '新竹"' }, to: { name: '台北' }, dep, train: { no: '123' } }), /data-book="\{&#34;sys&#34;:&#34;hsr&#34;,&#34;from&#34;/, 'its data escaped');
  const was = globalThis.fetch;
  const asked = [];
  globalThis.fetch = async url => {
    const u = new URL(url);
    asked.push(Object.fromEntries(u.searchParams));
    if (!u.pathname.endsWith('/transit/book')) return new Response('', { status: 503 });
    return answer({ url: u.searchParams.get('app') === '1' ? 'https://ets.thsrc.com.tw/queryTrain?s=1' : 'https://irs.thsrc.com.tw/IMINT/?queryData=t' });
  };
  api.useSession({ ensureToken: async () => 'tok' });
  try {
    const trip = { from: '新竹', to: '台北', date: '2026-11-10', time: '13:10', no: '123' };
    assert.deepEqual(await bookWays(trip), { app: 'https://ets.thsrc.com.tw/queryTrain?s=1', web: 'https://irs.thsrc.com.tw/IMINT/?queryData=t' });
    const app = asked.find(a => a.app === '1');
    const web = asked.find(a => !a.app);
    assert.deepEqual([app.sys, app.from, app.to, app.date, app.time, app.no], ['hsr', '新竹', '台北', '2026-11-10', '13:10', '123']);
    assert.ok(web, 'the website’s too');
    // (The app's refused: the website's alone; neither: nothing to open.)
    globalThis.fetch = async url => (new URL(url).searchParams.get('app') === '1' ? new Response(JSON.stringify({ code: 'TDX_FAILED' }), { status: 502 }) : answer({ url: 'https://irs.thsrc.com.tw/IMINT/?queryData=t' }));
    assert.deepEqual(await bookWays(trip), { app: null, web: 'https://irs.thsrc.com.tw/IMINT/?queryData=t' });
    globalThis.fetch = async () => answer({ url: 'javascript:alert(1)' });
    assert.deepEqual(await bookWays(trip), { app: null, web: null }, 'only an https link');
  } finally {
    globalThis.fetch = was;
    api.useSession(null);
  }
});

// Jay 11-29 "where is my 台鐵導訂": 查時刻's trains were all checked as 高鐵's, and a Google plan's
// 台鐵 ride carries its number only in its name.
test('台鐵 rides get the booking: by the timetable, by the name, and on 查時刻', async () => {
  await allowBooking();
  const { canBook, bookHtml } = await import('../public/lib/book.mjs');
  const dep = Date.now() + 3_600_000;
  assert.equal(canBook({ mode: 'tra', dep, short: '區間 1231' }), true);
  assert.match(bookHtml({ mode: 'tra', dep, short: '區間 1231' }), /&#34;no&#34;:&#34;1231&#34;/);
  // 查時刻's train (12-14: its button was still kept to 高鐵's trains alone).
  const { trainBookHtml } = await import('../public/lib/book.mjs');
  const ride = { from: '新竹', to: '臺北', dep };
  assert.match(trainBookHtml({ sys: 'tra', no: '134' }, ride, 'ot-pin-train'), /&#34;sys&#34;:&#34;tra&#34;.*&#34;no&#34;:&#34;134&#34;/);
  assert.match(trainBookHtml({ sys: 'hsr', no: '670' }, ride, 'ot-pin-train'), /&#34;sys&#34;:&#34;hsr&#34;/);
  assert.equal(trainBookHtml({ sys: 'tra', no: '134' }, { ...ride, dep: Date.now() - 600_000 }), '', 'gone');
});

// Jay 12-15: a new TDX account without 訂票導訂 yet. The buttons go while the proxy
// says TDX refuses, and come back by themselves the day it allows.
test('訂票 only where TDX lets Orbit’s key book: closed hides the buttons, open brings them back', async () => {
  const api = await import('../public/lib/api.mjs');
  const { canBook, bookHtml, checkBooking, bookOpen } = await import('../public/lib/book.mjs');
  const dep = Date.now() + 3_600_000;
  const hsr = { mode: 'hsr', dep, train: { no: '123' } };
  const tra = { mode: 'tra', dep, train: { no: '1831' } };
  assert.match(bookHtml(tra), /data-book-sys="tra"/, 'each pill says its railway (hidden at once by transit.css)');
  const was = globalThis.fetch;
  const root = { dataset: {} };
  globalThis.document = { documentElement: root };
  let say = { hsr: false, tra: false };
  globalThis.fetch = async url => (new URL(url).searchParams.get('check') === '1' ? answer(say) : new Response('', { status: 503 }));
  api.useSession({ ensureToken: async () => 'tok' });
  try {
    await checkBooking();
    assert.equal(canBook(hsr), false);
    assert.equal(canBook(tra), false);
    assert.equal(root.dataset.bookOff, 'hsr tra');
    say = { hsr: true, tra: false };
    const pending = checkBooking();
    assert.equal(root.dataset.bookOff, 'hsr tra');
    assert.equal(canBook(hsr), false);
    const { trainBookHtml, openBooking } = await import('../public/lib/book.mjs');
    const ride = { dep };
    assert.match(trainBookHtml({ sys: 'hsr', no: '670' }, ride), /data-book-sys="hsr"/);
    await pending;
    assert.equal(trainBookHtml({ sys: 'tra', no: '134' }, ride), '');
    assert.equal(await openBooking({ sys: 'tra' }), false);
    assert.deepEqual([canBook(hsr), canBook(tra), root.dataset.bookOff], [true, false, 'tra']);
    say = { hsr: true, tra: true };
    await checkBooking();
    assert.deepEqual([canBook(hsr), canBook(tra), root.dataset.bookOff], [true, true, undefined], 'both back, nothing to flip');
    // (No answer closes both.)
    globalThis.fetch = async () => new Response('', { status: 503 });
    await checkBooking();
    assert.equal(bookOpen('tra'), false);
  } finally {
    globalThis.fetch = was;
    delete globalThis.document;
    api.useSession(null);
  }
});

test('cold start ignores a previous grant and a failed recheck closes each railway', async t => {
  const api = await import('../public/lib/api.mjs');
  const was = globalThis.fetch;
  const storage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  t.after(() => {
    globalThis.fetch = was;
    api.useSession(null);
    if (storage) Object.defineProperty(globalThis, 'localStorage', storage);
    else delete globalThis.localStorage;
  });
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: () => '{"hsr":true,"tra":true}' } });
  const { bookOpen, checkBooking } = await import('../public/lib/book.mjs?cold');
  const both = () => [bookOpen('hsr'), bookOpen('tra')];
  assert.deepEqual(both(), [false, false]);
  api.useSession({ ensureToken: async () => 'tok' });
  globalThis.fetch = async () => answer({ tra: true });
  await checkBooking();
  assert.deepEqual(both(), [false, true]);
  globalThis.fetch = async () => new Response('', { status: 403 });
  await checkBooking();
  assert.deepEqual(both(), [false, false]);
});
