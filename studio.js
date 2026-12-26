/* The studio, signed in.

   This page never talks to the pod. It adds a row to a table and puts
   files in a folder; the pod, when it is awake, comes looking. What a
   signed-in person may see or add is decided by the rules in the
   database (setup/website.sql in the studio's repo), not by this file.

   Which picture models there are, and what they cost, comes from the pod
   too, so a new model needs no change here. */
(function () {
  'use strict';

  /* Both are public on purpose. The other key, "secret" or
     "service_role", belongs on the pod and never in this repo. */
  var URL_ = 'https://amkyysfacbxcfpuwnsoo.supabase.co';
  var KEY = 'sb_publishable_eLjNAEhRon0RNQqtUQHluA_XNm6ld14';

  var db = supabase.createClient(URL_, KEY);
  var view = document.getElementById('view');
  var top_ = document.getElementById('top');
  var notice = document.getElementById('notice');
  var COLS = 'id,created_at,kind,prompt,options,status,result_path,' +
    'thumb_path,result_text,error,usd';
  var PAGE = 24;

  var S = {
    user: null, member: null, studio: null, jobs: [], more: false,
    route: '', timer: 0, links: {}, words: {}, last: null, seen: ''
  };

  /* ---- small helpers ---------------------------------------------- */
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = text;
    return n;
  }
  function add(parent) {
    for (var i = 1; i < arguments.length; i++)
      if (arguments[i]) parent.appendChild(arguments[i]);
    return parent;
  }
  function button(text, cls, fn) {
    var b = el('button', cls, text);
    b.type = 'button';
    b.addEventListener('click', fn);
    return b;
  }
  function show(id) {
    view.replaceChildren(document.getElementById(id).content.cloneNode(true));
  }
  function $(q, root) { return (root || document).querySelector(q); }
  function $$(q, root) {
    return Array.prototype.slice.call((root || document).querySelectorAll(q));
  }
  function ok(r) { if (r.error) throw r.error; return r.data; }
  function money(usd) {
    /* Up to the next cent: never cheaper than it turns out to be. */
    return '$' + (Math.ceil(usd * 100 - 0.01) / 100).toFixed(2);
  }
  function busy(j) { return j.status === 'queued' || j.status === 'running'; }
  function day(t) {
    return new Date(t).toLocaleDateString(undefined,
      { day: 'numeric', month: 'long' });
  }

  var KIND = {
    describe: 'Picture', swap: 'Picture, new character',
    swapkeep: 'Picture, same outfit', change: 'Picture, changed',
    propose: 'Prompt'
  };
  function title(j) {
    return j.prompt || {
      swap: 'A new character', swapkeep: 'Same outfit, new person',
      propose: 'Prompt from a picture'
    }[j.kind] || 'Picture';
  }

  /* ---- is the studio awake? ----------------------------------------- */
  function awake() {
    return !!(S.studio && S.studio.seen_at &&
      Date.now() - new Date(S.studio.seen_at) < 150000);
  }
  function models() {
    return (S.studio && S.studio.catalog && S.studio.catalog.image_models)
      || [];
  }
  function tell() {
    var text = '', bad = false;
    /* Nothing known yet: whatever is being said about that stays. */
    if (S.user && !S.member) return;
    if (S.user && S.member && !S.member.active) {
      text = 'This account is not allowed to make anything yet.';
      bad = true;
    } else if (S.user && S.member && !awake()) {
      text = S.jobs.some(busy)
        ? 'The studio is asleep. Your work waits, and starts when the pod is on.'
        : 'The studio is asleep. You can still send work. It starts when the pod is on.';
    }
    notice.textContent = text;
    notice.hidden = !text;
    notice.className = 'notice' + (bad ? ' bad' : '');
  }

  /* ---- reading ------------------------------------------------------ */
  function load() {
    var n = Math.max(PAGE, S.jobs.length);
    return Promise.all([
      db.from('jobs').select(COLS).order('created_at', { ascending: false })
        .limit(n + 1),
      db.from('studio').select('seen_at,catalog').maybeSingle(),
      db.from('members').select('active,daily_limit').maybeSingle()
    ]).then(function (r) {
      var rows = ok(r[0]);
      S.more = rows.length > n;
      S.jobs = rows.slice(0, n);
      S.studio = ok(r[1]);
      S.member = ok(r[2]) || { active: false };
      return sign(S.jobs.map(function (j) { return j.thumb_path; }));
    });
  }

  /* Files are private. Each is shown through a link good for an hour,
     asked for again ten minutes before it ends. */
  function sign(paths) {
    var now = Date.now(), need = paths.filter(function (p) {
      return p && !(S.links[p] && S.links[p].until > now);
    });
    if (!need.length) return Promise.resolve();
    return db.storage.from('results').createSignedUrls(need, 3600)
      .then(function (r) {
        ok(r).forEach(function (x) {
          if (x.signedUrl)
            S.links[x.path] = { url: x.signedUrl, until: now + 3000000 };
        });
      });
  }
  function link(p) { return p && S.links[p] ? S.links[p].url : ''; }

  /* ---- a piece of work, small --------------------------------------- */
  function waiting(j) {
    var w = el('div', 'wait' + (j.status === 'failed' ? ' bad' : ''));
    if (j.status === 'failed') return add(w, el('span', '', j.error ||
      'The studio could not finish this one.'));
    if (j.status === 'running' || awake()) add(w, el('i'));
    return add(w, el('span', '', j.status === 'running'
      ? (j.kind === 'propose' ? 'Reading the picture' : 'Drawing')
      : (awake() ? 'Next in line' : 'Waiting for the studio')));
  }
  function tile(j) {
    var a = el('a', 'tile');
    a.href = '#item-' + j.id;
    if (j.status !== 'done') add(a, waiting(j));
    else if (j.kind === 'propose') add(a, el('div', 'words', j.result_text));
    else {
      var i = el('img', 'pic');
      i.src = link(j.thumb_path || j.result_path);
      i.alt = '';
      i.loading = 'lazy';
      add(a, i);
    }
    var bad = j.status === 'failed';
    return add(a, el('b', '', title(j)),
      el('small', bad ? 'bad' : '', bad ? 'Did not work'
        : (KIND[j.kind] || '') + (busy(j) ? '' : ', ' + day(j.created_at))));
  }
  function fill(box, jobs) {
    box.replaceChildren();
    if (!jobs.length) {
      var p = el('p', 'empty', 'Nothing here yet. ');
      var a = el('a', 'link', 'Make your first picture');
      a.href = '#picture';
      return add(box, add(p, a));
    }
    jobs.forEach(function (j) { add(box, tile(j)); });
  }

  /* ---- saving, copying, cancelling ----------------------------------- */
  function save(j, b) {
    b.disabled = true;
    db.storage.from('results').download(j.result_path).then(function (r) {
      var a = el('a'), u = URL.createObjectURL(ok(r));
      a.href = u;
      a.download = (title(j).replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
        .slice(0, 50).trim() || 'picture') +
        j.result_path.slice(j.result_path.lastIndexOf('.'));
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(function () { URL.revokeObjectURL(u); }, 60000);
    }).catch(function () { b.textContent = 'Could not download, try again'; })
      .then(function () { b.disabled = false; });
  }
  function copy(text, b) {
    navigator.clipboard.writeText(text).then(function () {
      b.textContent = 'Copied';
      setTimeout(function () { b.textContent = 'Copy'; }, 2000);
    }, function () { b.textContent = 'Select the text to copy it'; });
  }
  function cancel(j, b) {
    b.disabled = true;
    db.from('jobs').delete().eq('id', j.id).select('id').then(function (r) {
      /* No row back: the pod took it a moment earlier. */
      if (!r.error && r.data.length) {
        S.jobs = S.jobs.filter(function (x) { return x.id !== j.id; });
        if (S.last === j.id) S.last = null;
        if (S.route.indexOf('item-') === 0) location.hash = '#library';
      }
      return refresh();
    });
  }
  function reuse(j) {
    S.draft = { kind: 'describe', prompt: j.result_text || j.prompt || '' };
    if (S.route === 'picture') draw(); else location.hash = '#picture';
  }
  function actions(j) {
    var a = el('div', 'acts');
    if (j.status === 'queued')
      add(a, button('Cancel', 'line', function () { cancel(j, this); }));
    if (j.status === 'done' && j.kind === 'propose')
      add(a, button('Make this picture', 'dark', function () { reuse(j); }),
        button('Copy', 'line', function () { copy(j.result_text, this); }));
    if (j.status === 'done' && j.result_path)
      add(a, button('Download', 'dark', function () { save(j, this); }));
    if (!busy(j) && j.kind === 'describe')
      add(a, button(j.status === 'failed' ? 'Try other words'
        : 'Use the words again', 'line', function () { reuse(j); }));
    return a.childNodes.length ? a : null;
  }

  /* ---- sending work --------------------------------------------------- */
  function upload(file) {
    return shrink(file).then(function (blob) {
      var ext = { 'image/png': '.png', 'image/webp': '.webp' }[blob.type]
        || '.jpg';
      var path = S.user.id + '/' + crypto.randomUUID() + ext;
      return db.storage.from('uploads').upload(path, blob,
        { contentType: blob.type || 'image/jpeg' })
        .then(function (r) { ok(r); return path; });
    });
  }
  /* A photo straight off a camera is far bigger than any model reads. */
  function shrink(file) {
    if (file.size < 7e6) return Promise.resolve(file);
    return createImageBitmap(file).then(function (bmp) {
      var k = Math.min(1, 3840 / Math.max(bmp.width, bmp.height));
      var c = el('canvas');
      c.width = Math.round(bmp.width * k);
      c.height = Math.round(bmp.height * k);
      c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
      return new Promise(function (done) {
        c.toBlob(function (b) { done(b || file); }, 'image/jpeg', 0.93);
      });
    }).catch(function () { return file; });
  }
  function why(e) {
    var m = (e && e.message) || '';
    if (e && e.code === '42501')
      return S.member && S.member.active
        ? 'The studio is not taking more work right now. You may have reached today’s limit of '
          + S.member.daily_limit + '.'
        : 'This account is not allowed to make anything yet.';
    if (/fetch|network/i.test(m)) return 'No connection. Nothing was sent.';
    return 'That did not go through. ' + m;
  }
  function send(job, source, reference) {
    return Promise.all([
      source ? upload(source) : null, reference ? upload(reference) : null
    ]).then(function (p) {
      job.source_path = p[0];
      job.reference_path = p[1];
      return db.from('jobs').insert(job).select(COLS).single();
    }).then(function (r) {
      var j = ok(r);
      S.jobs.unshift(j);
      S.last = j.id;
      return j;
    });
  }

  /* ---- the picture page ------------------------------------------------ */
  var SAY = {
    describe: { prompt: 'What should it show?',
      hint: 'Portrait of a queen in a red and gold saree, soft forest light, gentle smile' },
    swap: { source: 'The picture', reference: 'The new character',
      prompt: 'Who is replaced? Only needed if there are several.',
      hint: 'Replace the man on the left' },
    swapkeep: { source: 'The picture with the outfit',
      reference: 'The new person',
      prompt: 'Who is replaced? Only needed if there are several.',
      hint: 'Replace the woman in the red saree' },
    propose: { source: 'The picture you like',
      prompt: 'Something else in the same style? Leave empty to copy the picture.',
      hint: 'The same light and mood, but a lion by a river' }
  };
  function price(size, id, pictures) {
    var m = models().filter(function (x) { return x.id === id; })[0]
      || models()[0];
    var usd = m && m.usd && m.usd[size];
    return usd ? usd + (m.usd_ref || 0) * pictures : null;
  }
  function pictureView() {
    show('t-picture');
    var f = $('#make'), d = S.draft || {};
    S.draft = null;
    var kind = d.kind || S.kind || 'describe';
    $('input[value="' + kind + '"]', $('#kinds')).checked = true;
    if (d.prompt) S.words[kind] = d.prompt;
    var shown = '';
    offer();

    function sync() {
      var k = S.kind = f.elements.kind.value, say = SAY[k];
      /* Each tool keeps its own words: a description typed for a new
         picture is no instruction for a swap. */
      if (shown !== k) f.elements.prompt.value = S.words[k] || '';
      shown = k;
      $$('[data-for]', f).forEach(function (n) {
        n.hidden = n.getAttribute('data-for').split(' ').indexOf(k) < 0;
      });
      if (!models().length) $('#model-row').hidden = true;
      $$('[data-label]', f).forEach(function (n) {
        n.textContent = say[n.getAttribute('data-label')] || '';
      });
      f.elements.prompt.placeholder = say.hint;
      f.elements.prompt.rows = k === 'describe' ? 5 : 2;
      var usd = k === 'propose' ? null : price(f.elements.size.value,
        f.elements.model.value, k === 'describe' ? 0 : 2);
      $('#go').textContent = k === 'propose' ? 'Write the prompt'
        : 'Make it' + (usd ? ', about ' + money(usd) : '');
    }
    f.elements.prompt.addEventListener('input', function () {
      S.words[shown] = this.value;
    });
    f.addEventListener('change', function (e) {
      $('#make-error').textContent = '';
      if (e.target.type === 'file') preview(e.target);
      sync();
    });
    $$('.drop', f).forEach(function (n) {
      ['dragenter', 'dragover'].forEach(function (t) {
        n.addEventListener(t, function () { n.classList.add('over'); });
      });
      ['dragleave', 'drop'].forEach(function (t) {
        n.addEventListener(t, function () { n.classList.remove('over'); });
      });
    });
    f.addEventListener('submit', function (e) {
      e.preventDefault();
      var x = f.elements, k = x.kind.value, err = $('#make-error');
      var src = k !== 'describe' && x.source.files[0];
      var ref = (k === 'swap' || k === 'swapkeep') && x.reference.files[0];
      var words = x.prompt.value.trim();
      err.textContent = k === 'describe' && !words
        ? 'Say what the picture should show.'
        : k !== 'describe' && !src ? 'Add the picture first.'
          : (k === 'swap' || k === 'swapkeep') && !ref
            ? 'Add a picture of who comes in.' : '';
      if (err.textContent) return;
      var opt = {};
      if (k === 'describe') opt.shape = x.shape.value;
      if (k !== 'propose') {
        opt.size = x.size.value;
        if (x.model.value) opt.model = x.model.value;
      }
      $('#go').disabled = true;
      $('#go').textContent = src ? 'Sending the picture' : 'Sending';
      send({ kind: k, prompt: words || null, options: opt }, src, ref)
        .then(function () { last(true); schedule(1500); },
          function (bad) { err.textContent = why(bad); })
        .then(function () {
          if ($('#go')) { $('#go').disabled = false; sync(); }
        });
    });
    S.sync = sync;
    sync();
    last();
  }
  function preview(input) {
    var box = input.parentNode, img = $('img', box), f = input.files[0];
    if (img.src) URL.revokeObjectURL(img.src);
    img.hidden = !f;
    box.classList.toggle('has', !!f);
    if (f) img.src = URL.createObjectURL(f); else img.removeAttribute('src');
  }
  /* The models this pod can use, kept in step without losing the choice. */
  function offer() {
    var s = $('#make') && $('#make').elements.model;
    if (!s) return;
    var ids = models().map(function (m) { return m.id; }).join();
    if (s.getAttribute('data-ids') === ids) return;
    var was = s.value;
    s.replaceChildren();
    models().forEach(function (m) {
      var o = el('option', '', m.name + (m.note ? ' (' + m.note + ')' : ''));
      o.value = m.id;
      add(s, o);
    });
    s.setAttribute('data-ids', ids);
    if (was && ids.indexOf(was) >= 0) s.value = was;
  }
  function last(scroll) {
    var box = $('#last');
    if (!box) return;
    var j = S.jobs.filter(function (x) { return x.id === S.last; })[0]
      || S.jobs[0];
    if (!j) return;
    var a = tile(j);
    a.lastChild.remove();
    box.replaceChildren(a);
    add(box, actions(j));
    if (scroll && box.getBoundingClientRect().top > innerHeight * 0.8)
      box.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  /* ---- one piece of work ------------------------------------------------ */
  function itemView(id) {
    var j = S.jobs.filter(function (x) { return x.id === id; })[0];
    if (!j) {
      if (!/^[0-9a-f-]{36}$/.test(id)) return missing();
      view.replaceChildren();
      return db.from('jobs').select(COLS).eq('id', id).maybeSingle()
        .then(function (r) {
          if (r.error || !r.data) return missing();
          S.jobs.push(r.data);
          if (S.route === 'item-' + id) itemView(id);
        });
    }
    var box = el('div', 'item'), left = el('div', 'show'),
      side = el('div', 'side');
    if (j.status !== 'done') add(left, waiting(j));
    else if (j.kind === 'propose')
      add(left, el('p', 'prompt', j.result_text));
    else {
      var i = el('img', 'shown');
      i.alt = title(j);
      i.src = link(j.result_path) || link(j.thumb_path);
      add(left, i);
      if (!link(j.result_path)) sign([j.result_path]).then(function () {
        if (link(j.result_path)) i.src = link(j.result_path);
      });
    }
    var long = title(j).length > 60;
    add(side, el('h1', '', long ? KIND[j.kind] : title(j)));
    if (long) add(side, el('p', 'meta', title(j)));
    add(side, el('p', 'meta', KIND[j.kind] + ', ' + day(j.created_at)
      + (j.usd ? ', cost ' + money(+j.usd) : '')),
      actions(j));
    if (j.status === 'done' && j.result_path) add(side, changeBox(j));
    view.replaceChildren(add(box, left, side));
  }
  function missing() {
    view.replaceChildren(el('h1', '', 'That is not in your library'));
    var a = el('a', 'link', 'Go to your library');
    a.href = '#library';
    add(view, a);
  }
  function changeBox(j) {
    var f = el('form', 'changebox'), l = el('label'), t = el('textarea'),
      b = el('button', 'blue'), e = el('p', 'error');
    var o = j.options || {}, size = o.size || '1K',
      usd = price(size, o.model, 1);
    t.rows = 2;
    t.maxLength = 2000;
    t.placeholder = 'Make the saree green';
    e.setAttribute('role', 'alert');
    var say = 'Change it' + (usd ? ', about ' + money(usd) : '');
    b.textContent = say;
    f.addEventListener('submit', function (ev) {
      ev.preventDefault();
      if (!t.value.trim()) { e.textContent = 'Say what should change.'; return; }
      b.disabled = true;
      b.textContent = 'Sending';
      e.textContent = '';
      var opt = { size: size };
      if (o.model && models().some(function (m) { return m.id === o.model; }))
        opt.model = o.model;
      db.storage.from('results').download(j.result_path).then(function (r) {
        return send({ kind: 'change', prompt: t.value.trim(), options: opt },
          ok(r));
      }).then(function (n) { location.hash = '#item-' + n.id; },
        function (bad) {
          e.textContent = why(bad);
          b.disabled = false;
          b.textContent = say;
        });
    });
    add(l, el('span', 'lbl', 'What should change?'), t);
    return add(f, l, b, e);
  }

  /* ---- which page -------------------------------------------------------- */
  function draw() {
    top_.hidden = !S.user;
    tell();
    if (!S.user) return login();
    var r = S.route;
    $$('[data-nav]').forEach(function (a) {
      var here = a.getAttribute('data-nav') ===
        (r.indexOf('item-') === 0 ? 'library' : r);
      if (here) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    });
    if (r === 'picture') return pictureView();
    if (r === 'library') {
      show('t-library');
      fill($('#all'), S.jobs);
      $('#more').hidden = !S.more;
      $('#more').addEventListener('click', older);
      return;
    }
    if (r.indexOf('item-') === 0) return itemView(r.slice(5));
    show('t-home');
    fill($('#latest'), S.jobs.slice(0, 4));
  }
  function older() {
    var b = this, end = S.jobs[S.jobs.length - 1];
    b.disabled = true;
    db.from('jobs').select(COLS).order('created_at', { ascending: false })
      .lt('created_at', end.created_at).limit(PAGE + 1).then(function (r) {
        var rows = ok(r);
        S.more = rows.length > PAGE;
        rows = rows.slice(0, PAGE);
        return sign(rows.map(function (j) { return j.thumb_path; }))
          .then(function () {
            S.jobs = S.jobs.concat(rows);
            rows.forEach(function (j) { add($('#all'), tile(j)); });
            b.hidden = !S.more;
          });
      }).catch(function () {}).then(function () { b.disabled = false; });
  }
  function go() {
    var r = location.hash.slice(1) || 'home';
    if (r !== S.route && S.route) window.scrollTo(0, 0);
    S.route = r;
    draw();
    if (S.user) schedule(300);
  }

  /* New facts, put on the page without disturbing what is being typed. */
  function repaint() {
    tell();
    var now = JSON.stringify([awake(), S.jobs.map(function (j) {
      return j.id + j.status;
    })]);
    var same = now === S.seen;
    S.seen = now;
    if (S.route === 'picture') {
      offer();
      if (S.sync && $('#go') && !$('#go').disabled) S.sync();
      if (!same) last();
      return;
    }
    if (same) return;
    if (S.route.indexOf('item-') === 0 && $('textarea', view) &&
        $('textarea', view).value) return;
    if (S.route === 'library') fill($('#all'), S.jobs);
    else draw();
  }
  function refresh() {
    clearTimeout(S.timer);
    if (!S.user) return Promise.resolve();
    return load().then(repaint, function (e) {
      notice.textContent = /relation|schema cache|does not exist|permission denied/i
        .test(e.message || '')
        ? 'The database is not set up yet. Run setup/website.sql in Supabase.'
        : 'No connection. Trying again.';
      notice.className = 'notice bad';
      notice.hidden = false;
    }).then(function () { schedule(S.jobs.some(busy) ? 4000 : 25000); });
  }
  function schedule(ms) {
    clearTimeout(S.timer);
    S.timer = setTimeout(function () {
      if (document.hidden) return schedule(2000);
      refresh();
    }, ms);
  }

  /* ---- signing in ---------------------------------------------------------- */
  function login() {
    show('t-login');
    var f = $('#login');
    f.addEventListener('submit', function (e) {
      e.preventDefault();
      var b = $('button', f), err = $('.error', f);
      b.disabled = true;
      err.textContent = '';
      db.auth.signInWithPassword({
        email: f.elements.email.value.trim(),
        password: f.elements.password.value
      }).then(function (r) {
        if (!r.error) return;
        b.disabled = false;
        err.textContent = r.error.code === 'invalid_credentials'
          ? 'That email and password do not match.'
          : r.error.code === 'email_not_confirmed'
            ? 'This account is not confirmed yet. Confirm it in Supabase, under Authentication.'
            : why(r.error);
      });
    });
  }
  document.getElementById('signout').addEventListener('click', function () {
    db.auth.signOut({ scope: 'local' });
  });
  window.addEventListener('hashchange', go);

  /* Supabase asks that nothing be awaited inside this callback. */
  db.auth.onAuthStateChange(function (_, session) {
    var user = session ? session.user : null;
    if ((user && user.id) === (S.user && S.user.id) && S.route) return;
    clearTimeout(S.timer);
    S.user = user;
    S.jobs = [];
    S.links = {};
    S.words = {};
    S.last = null;
    S.member = S.studio = null;
    S.seen = '';
    S.route = location.hash.slice(1) || 'home';
    setTimeout(function () {
      if (!S.user) return draw();
      top_.hidden = false;
      refresh().then(draw);
    }, 0);
  });
})();
