/* Two small things: the before/after slider, and the reel.

   The reel is built from public.json rather than written into the HTML,
   so publishing a clip is a command on the pod plus a push - not an
   edit to this page. Nothing here talks to the studio; the manifest is
   a static file the CDN serves like any other. */
(function () {
  'use strict';

  /* ---- before / after slider ---- */
  var input = document.getElementById('split');
  var box = document.querySelector('.compare');
  if (input && box) {
    var paint = function () {
      box.style.setProperty('--split', input.value + '%');
    };
    input.addEventListener('input', paint);
    paint();
  }

  /* ---- the reel ---- */
  var reel = document.getElementById('reel');
  if (!reel) return;

  var say = function (text) {
    var p = document.createElement('p');
    p.className = 'note';
    p.textContent = text;
    reel.parentNode.insertBefore(p, reel.nextSibling);
  };

  var card = function (c) {
    var fig = document.createElement('figure');

    var v = document.createElement('video');
    v.src = c.src;
    if (c.poster) v.poster = c.poster;
    v.preload = 'none';
    v.controls = true;
    v.muted = true;
    v.loop = true;
    v.playsInline = true;
    /* width and height stop the page reflowing as each one loads;
       the stylesheet overrides both with width:100% and height:auto. */
    if (c.width) v.width = c.width;
    if (c.height) v.height = c.height;
    fig.appendChild(v);

    var cap = document.createElement('figcaption');
    if (c.title) {
      var t = document.createElement('b');
      t.textContent = c.title;
      cap.appendChild(t);
    }
    if (c.note) cap.appendChild(document.createTextNode(c.note));

    var bits = [];
    if (c.seconds) bits.push(c.seconds + 's');
    if (c.fps) bits.push(c.fps + 'fps');
    if (c.made) bits.push(c.made);
    if (bits.length) {
      var m = document.createElement('span');
      m.className = 'meta';
      m.textContent = bits.join(' · ');
      cap.appendChild(m);
    }
    fig.appendChild(cap);
    return fig;
  };

  fetch('public.json', { cache: 'no-cache' })
    .then(function (r) {
      if (!r.ok) throw new Error(r.status + ' ' + r.statusText);
      return r.json();
    })
    .then(function (data) {
      var clips = (data && data.clips) || [];
      if (!clips.length) {
        say('Nothing published yet.');
        return;
      }
      var frag = document.createDocumentFragment();
      clips.forEach(function (c) {
        if (c && c.src) frag.appendChild(card(c));
      });
      reel.appendChild(frag);
    })
    .catch(function () {
      say('The reel could not be loaded just now.');
    });
})();
