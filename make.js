/* Queue a job, then watch for it to finish.

   Nothing here talks to the pod. It inserts a row and uploads a file;
   the pod comes looking when it is awake. If it is asleep the job sits
   in the queue, which is the whole point of having one. */
(function () {
  'use strict';

  /* ---- paste these two from the Supabase dashboard ------------------
     Project Settings -> API Keys.

     Take the PUBLIC one. Depending on how new the project is it is
     called either "publishable" (sb_publishable_...) or "anon" - they
     are the same thing under two names, and the rules in
     setup/jobs.sql treat both as the anon role.

     Never put the other one here. That is "secret" (sb_secret_...) or
     "service_role", it bypasses every rule in that file, and it
     belongs on the pod alone. */
  var SUPABASE_URL = 'https://amkyysfacbxcfpuwnsoo.supabase.co';
  var ANON_KEY = 'sb_publishable_eLjNAEhRon0RNQqtUQHluA_XNm6ld14';
  /* This key is meant to be published. What anyone may do while
     holding it is decided by the policies, not by hiding it. */

  var form = document.getElementById('form');
  if (!form) return;

  var statusEl = document.getElementById('status');
  var jobsEl = document.getElementById('jobs');
  var section = document.getElementById('jobs-section');
  var codeEl = document.getElementById('code');
  var go = document.getElementById('go');

  /* ---- small helpers ---------------------------------------------- */
  function store(key, val) {
    try {
      if (val === undefined) return localStorage.getItem(key);
      localStorage.setItem(key, val);
    } catch (e) { /* private window, blocked storage - carry on */ }
    return val;
  }

  function owner() {
    var id = store('studio.owner');
    if (!id) {
      id = (crypto.randomUUID && crypto.randomUUID()) ||
        'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
          var r = Math.random() * 16 | 0;
          return (c === 'x' ? r : (r & 0x3 | 0x8)).toString(16);
        });
      store('studio.owner', id);
    }
    return id;
  }

  function mine() {
    try { return JSON.parse(store('studio.jobs') || '[]'); }
    catch (e) { return []; }
  }

  function remember(id) {
    var all = mine();
    all.unshift(id);
    store('studio.jobs', JSON.stringify(all.slice(0, 20)));
  }

  function headers(extra) {
    var h = {
      apikey: ANON_KEY,
      Authorization: 'Bearer ' + ANON_KEY,
      'x-owner': owner()
    };
    for (var k in extra) if (extra.hasOwnProperty(k)) h[k] = extra[k];
    return h;
  }

  function say(text, bad) {
    statusEl.textContent = text;
    statusEl.className = 'status' + (bad ? ' bad' : '');
  }

  /* ---- which fields belong to which task -------------------------- */
  var LABELS = {
    describe: ['Describe the picture', 'What you want to see.',
      'a brass orrery on a cluttered desk, candlelight, shallow focus'],
    swap: ['What should change',
      'Optional. Say anything beyond the swap itself.',
      'keep the armour and the firelight, change only who is wearing it'],
    propose: ['What are you after',
      'Optional. Steers the prompt it writes.',
      'I want to make something in this style, but at sea']
  };

  function kind() {
    return form.querySelector('input[name="kind"]:checked').value;
  }

  function sync() {
    var k = kind();
    Array.prototype.forEach.call(
      form.querySelectorAll('[data-for]'), function (el) {
        el.hidden = el.getAttribute('data-for').split(' ').indexOf(k) < 0;
      });
    document.getElementById('prompt-label').textContent = LABELS[k][0];
    document.getElementById('prompt-hint').textContent = LABELS[k][1];
    document.getElementById('prompt').placeholder = LABELS[k][2];
  }

  form.addEventListener('change', function (e) {
    if (e.target.name === 'kind') sync();
  });

  /* ---- upload one file to the uploads bucket ---------------------- */
  function upload(file) {
    var safe = file.name.replace(/[^A-Za-z0-9._-]/g, '_').slice(-60);
    var key = owner() + '/' + Date.now() + '-' + safe;
    return fetch(SUPABASE_URL + '/storage/v1/object/uploads/' + key, {
      method: 'POST',
      headers: headers({ 'Content-Type': file.type || 'application/octet-stream' }),
      body: file
    }).then(function (r) {
      if (!r.ok) throw new Error('could not upload ' + file.name);
      return key;
    });
  }

  /* ---- submit ------------------------------------------------------ */
  form.addEventListener('submit', function (e) {
    e.preventDefault();
    var k = kind();
    var prompt = document.getElementById('prompt').value.trim();
    var src = document.getElementById('source').files[0];
    var ref = document.getElementById('reference').files[0];
    var code = codeEl.value.trim();

    if (!code) return say('The access code is missing.', true);
    if (k === 'describe' && !prompt)
      return say('Say what the picture should be.', true);
    if (k !== 'describe' && !src)
      return say('Choose a picture to work on.', true);
    if (k === 'swap' && !ref)
      return say('Choose a picture of the new character.', true);

    go.disabled = true;
    say('Uploading…');
    store('studio.code', code);

    Promise.all([src ? upload(src) : null, ref ? upload(ref) : null])
      .then(function (keys) {
        say('Queueing…');
        /* ?select=id matters. Prefer: return=representation makes
           PostgREST do INSERT ... RETURNING *, and * means every
           column - including access_code and error_detail, which this
           key is deliberately not granted. The insert succeeds and
           handing the row back fails, which reads as "permission
           denied for table jobs". Naming the one column we want
           avoids it. */
        return fetch(SUPABASE_URL + '/rest/v1/jobs?select=id', {
          method: 'POST',
          headers: headers({
            'Content-Type': 'application/json',
            Prefer: 'return=representation'
          }),
          body: JSON.stringify({
            kind: k,
            prompt: prompt || null,
            source_path: keys[0],
            reference_path: keys[1],
            access_code: code,
            owner: owner()
          })
        });
      })
      .then(function (r) {
        /* 401 and 403 are different failures and must not share a
           message: one is this page being misconfigured, the other is
           the person typing the wrong code. Saying "wrong code" for a
           bad key sends you looking in the wrong place. */
        if (r.status === 401)
          throw new Error('This page’s key was rejected — that is a '
            + 'setup problem, not your code.');
        if (r.status === 403)
          throw new Error('That access code was not accepted.');
        if (!r.ok) {
          return r.text().then(function (body) {
            throw new Error('The queue refused it (' + r.status + '). '
              + body.slice(0, 200));
          });
        }
        return r.json();
      })
      .then(function (rows) {
        remember(rows[0].id);
        form.reset();
        codeEl.value = code;
        sync();
        say('Queued. It will run the next time the pod is up.');
        draw();
      })
      .catch(function (err) {
        say(err.message || 'Something went wrong.', true);
      })
      .then(function () { go.disabled = false; });
  });

  /* ---- watch ------------------------------------------------------- */
  function fetchMine() {
    var ids = mine();
    if (!ids.length) return Promise.resolve([]);
    var q = '(' + ids.map(function (i) { return '"' + i + '"'; }).join(',') + ')';
    /* Name the columns rather than asking for *. The browser is only
       granted some of them, and a * would ask for the ones it is not
       allowed and fail the whole request. */
    var cols = 'id,created_at,kind,prompt,status,result_path,result_text,error';
    return fetch(SUPABASE_URL + '/rest/v1/jobs?select=' + cols +
      '&id=in.' + encodeURIComponent(q) +
      '&order=created_at.desc', { headers: headers() })
      .then(function (r) { return r.ok ? r.json() : []; })
      .catch(function () { return []; });
  }

  var WORDS = {
    queued: 'Waiting for the pod',
    running: 'Running now',
    done: 'Done',
    failed: 'Failed'
  };

  function card(j) {
    var el = document.createElement('article');
    el.className = 'job ' + j.status;

    var head = document.createElement('p');
    head.className = 'job-head';
    var b = document.createElement('b');
    b.textContent = WORDS[j.status] || j.status;
    head.appendChild(b);
    head.appendChild(document.createTextNode(
      ' · ' + j.kind + ' · ' + j.id.slice(0, 8)));
    el.appendChild(head);

    if (j.prompt) {
      var p = document.createElement('p');
      p.className = 'job-prompt';
      p.textContent = j.prompt;
      el.appendChild(p);
    }

    if (j.status === 'done' && j.result_path) {
      var img = document.createElement('img');
      img.src = SUPABASE_URL + '/storage/v1/object/public/results/' +
        j.result_path;
      img.alt = j.prompt || 'the result';
      img.loading = 'lazy';
      el.appendChild(img);
    }
    if (j.status === 'done' && j.result_text) {
      var pre = document.createElement('pre');
      pre.textContent = j.result_text;
      el.appendChild(pre);
    }
    if (j.status === 'failed' && j.error) {
      var e = document.createElement('p');
      e.className = 'job-error';
      e.textContent = j.error;
      el.appendChild(e);
    }
    return el;
  }

  function draw() {
    fetchMine().then(function (rows) {
      section.hidden = !rows.length;
      jobsEl.textContent = '';
      var frag = document.createDocumentFragment();
      rows.forEach(function (j) { frag.appendChild(card(j)); });
      jobsEl.appendChild(frag);
    });
  }

  /* Poll while anything is unfinished; stop when everything has
     settled, so an open tab is not asking forever. */
  function tick() {
    fetchMine().then(function (rows) {
      section.hidden = !rows.length;
      jobsEl.textContent = '';
      var frag = document.createDocumentFragment();
      var busy = false;
      rows.forEach(function (j) {
        if (j.status === 'queued' || j.status === 'running') busy = true;
        frag.appendChild(card(j));
      });
      jobsEl.appendChild(frag);
      setTimeout(tick, busy ? 5000 : 30000);
    });
  }

  codeEl.value = store('studio.code') || '';
  sync();
  tick();
})();
