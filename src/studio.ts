/* The studio, signed in. TypeScript: the build turns this file into
   studio.js, and stops if anything below does not fit together.

   This page never talks to the pod. It adds a row to a table and puts
   files in a folder; the pod, when it is awake, comes looking. What a
   signed-in person may see or add is decided by the rules in the
   database (setup/website.sql in the studio's repo), not by this file.

   Which picture models there are, and what they cost, comes from the pod
   too, so a new model needs no change here. */
type Kind = 'describe' | 'swap' | 'swapkeep' | 'change' | 'propose';
type Status = 'queued' | 'running' | 'done' | 'failed';
type Size = '1K' | '2K' | '4K';

interface Options {
  size?: Size;
  shape?: string;
  model?: string;
}

/* One row of the jobs table, as this page may read it. */
interface Job {
  id: string;
  created_at: string;
  kind: Kind;
  prompt: string | null;
  options: Options | null;
  status: Status;
  result_path: string | null;
  thumb_path: string | null;
  result_text: string | null;
  error: string | null;
  usd: number | null;
}
interface NewJob {
  kind: Kind;
  prompt: string | null;
  options: Options;
  source_path?: string | null;
  reference_path?: string | null;
}
interface Model {
  id: string;
  name: string;
  note: string;
  usd: Partial<Record<Size, number>>;
  usd_ref: number;
}
interface Studio {
  seen_at: string | null;
  catalog: { image_models?: Model[] } | null;
}
interface Member {
  active: boolean;
  daily_limit: number;
}
interface Problem {
  message?: string;
  code?: string;
}

/* supabase.js, loaded by the page before this file. */
declare const supabase: {
  createClient: typeof import('@supabase/supabase-js').createClient;
};

(function () {
  'use strict';

  /* Both are public on purpose. The other key, "secret" or
     "service_role", belongs on the pod and never in this repo. */
  const URL_ = 'https://amkyysfacbxcfpuwnsoo.supabase.co';
  const KEY = 'sb_publishable_eLjNAEhRon0RNQqtUQHluA_XNm6ld14';

  const db = supabase.createClient(URL_, KEY);
  const view = byId('view');
  const top_ = byId('top');
  const notice = byId('notice');
  /* On one line, so that TypeScript can read the column names. */
  const COLS =
    'id,created_at,kind,prompt,options,status,result_path,thumb_path,result_text,error,usd';
  const PAGE = 24;

  /* Everything the page knows at this moment. */
  interface State {
    user: { id: string } | null;
    member: Member | null;
    studio: Studio | null;
    jobs: Job[];
    more: boolean;
    route: string;
    timer: number;
    links: Record<string, { url: string; until: number }>;
    words: Partial<Record<Kind, string>>;
    last: string | null;
    seen: string;
    kind: Kind;
    draft: { kind: Kind; prompt: string } | null;
    sync: (() => void) | null;
  }
  const S: State = {
    user: null,
    member: null,
    studio: null,
    jobs: [],
    more: false,
    route: '',
    timer: 0,
    links: {},
    words: {},
    last: null,
    seen: '',
    kind: 'describe',
    draft: null,
    sync: null,
  };

  /* ---- small helpers ---------------------------------------------- */
  function byId(id: string): HTMLElement {
    const n = document.getElementById(id);
    if (!n) throw new Error('studio.html has no #' + id);
    return n;
  }
  /* The first match, or null. `need` is for what must be there. */
  function find<T extends Element = HTMLElement>(
    q: string,
    root: ParentNode = document,
  ): T | null {
    return root.querySelector<T>(q);
  }
  function need<T extends Element = HTMLElement>(
    q: string,
    root: ParentNode = document,
  ): T {
    const n = find<T>(q, root);
    if (!n) throw new Error('nothing on the page matches ' + q);
    return n;
  }
  function all(q: string, root: ParentNode = document): HTMLElement[] {
    return Array.from(root.querySelectorAll<HTMLElement>(q));
  }
  function el<K extends keyof HTMLElementTagNameMap>(
    tag: K,
    cls = '',
    text?: string | null,
  ): HTMLElementTagNameMap[K] {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = text;
    return n;
  }
  function add<T extends Element>(
    parent: T,
    ...children: (Node | null | undefined)[]
  ): T {
    children.forEach((c) => {
      if (c) parent.appendChild(c);
    });
    return parent;
  }
  function button(
    text: string,
    cls: string,
    fn: (b: HTMLButtonElement) => void,
  ): HTMLButtonElement {
    const b = el('button', cls, text);
    b.type = 'button';
    b.addEventListener('click', () => {
      fn(b);
    });
    return b;
  }
  function show(id: string) {
    const t = byId(id) as HTMLTemplateElement;
    view.replaceChildren(t.content.cloneNode(true));
  }
  function ok<T>(r: { data: T; error: unknown }): NonNullable<T> {
    if (r.error) throw r.error;
    return r.data as NonNullable<T>;
  }
  function money(usd: number) {
    /* Up to the next cent: never cheaper than it turns out to be. */
    return '$' + (Math.ceil(usd * 100 - 0.01) / 100).toFixed(2);
  }
  function busy(j: Job) {
    return j.status === 'queued' || j.status === 'running';
  }
  function day(t: string) {
    return new Date(t).toLocaleDateString(undefined, {
      day: 'numeric',
      month: 'long',
    });
  }

  const KIND: Record<Kind, string> = {
    describe: 'Picture',
    swap: 'Picture, new character',
    swapkeep: 'Picture, same outfit',
    change: 'Picture, changed',
    propose: 'Prompt',
  };
  function title(j: Job): string {
    if (j.prompt) return j.prompt;
    if (j.kind === 'swap') return 'A new character';
    if (j.kind === 'swapkeep') return 'Same outfit, new person';
    if (j.kind === 'propose') return 'Prompt from a picture';
    return 'Picture';
  }

  /* ---- is the studio awake? ----------------------------------------- */
  function awake() {
    return !!(
      S.studio &&
      S.studio.seen_at &&
      Date.now() - new Date(S.studio.seen_at).getTime() < 150000
    );
  }
  function models(): Model[] {
    return (
      (S.studio && S.studio.catalog && S.studio.catalog.image_models) || []
    );
  }
  function tell() {
    let text = '';
    let bad = false;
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
    const n = Math.max(PAGE, S.jobs.length);
    return Promise.all([
      db
        .from('jobs')
        .select(COLS)
        .order('created_at', { ascending: false })
        .limit(n + 1),
      db.from('studio').select('seen_at,catalog').maybeSingle(),
      db.from('members').select('active,daily_limit').maybeSingle(),
    ]).then((r) => {
      const rows: Job[] = ok(r[0]);
      S.more = rows.length > n;
      S.jobs = rows.slice(0, n);
      S.studio = ok(r[1]) || null;
      S.member = ok(r[2]) || { active: false, daily_limit: 0 };
      return sign(
        S.jobs.map((j) => {
          return j.thumb_path;
        }),
      );
    });
  }

  /* Files are private. Each is shown through a link good for an hour,
     asked for again ten minutes before it ends. */
  function sign(paths: (string | null)[]): Promise<void> {
    const now = Date.now();
    const old = paths.filter((p): p is string => {
      return !!p && !(S.links[p] && S.links[p].until > now);
    });
    if (!old.length) return Promise.resolve();
    return db.storage
      .from('results')
      .createSignedUrls(old, 3600)
      .then((r) => {
        ok(r).forEach((x) => {
          if (x.signedUrl && x.path)
            S.links[x.path] = { url: x.signedUrl, until: now + 3000000 };
        });
      });
  }
  function link(p: string | null) {
    return p && S.links[p] ? S.links[p].url : '';
  }

  /* ---- a piece of work, small --------------------------------------- */
  function waiting(j: Job) {
    const w = el('div', 'wait' + (j.status === 'failed' ? ' bad' : ''));
    if (j.status === 'failed')
      return add(
        w,
        el('span', '', j.error || 'The studio could not finish this one.'),
      );
    if (j.status === 'running' || awake()) add(w, el('i'));
    return add(
      w,
      el(
        'span',
        '',
        j.status === 'running'
          ? j.kind === 'propose'
            ? 'Reading the picture'
            : 'Drawing'
          : awake()
            ? 'Next in line'
            : 'Waiting for the studio',
      ),
    );
  }
  function tile(j: Job) {
    const a = el('a', 'tile');
    a.href = '#item-' + j.id;
    if (j.status !== 'done') add(a, waiting(j));
    else if (j.kind === 'propose') add(a, el('div', 'words', j.result_text));
    else {
      const i = el('img', 'pic');
      i.src = link(j.thumb_path || j.result_path);
      i.alt = '';
      i.loading = 'lazy';
      add(a, i);
    }
    const bad = j.status === 'failed';
    return add(
      a,
      el('b', '', title(j)),
      el(
        'small',
        bad ? 'bad' : '',
        bad
          ? 'Did not work'
          : (KIND[j.kind] || '') + (busy(j) ? '' : ', ' + day(j.created_at)),
      ),
    );
  }
  function fill(box: HTMLElement, jobs: Job[]) {
    box.replaceChildren();
    if (!jobs.length) {
      const p = el('p', 'empty', 'Nothing here yet. ');
      const a = el('a', 'link', 'Make your first picture');
      a.href = '#picture';
      return add(box, add(p, a));
    }
    jobs.forEach((j) => {
      add(box, tile(j));
    });
  }

  /* ---- saving, copying, cancelling ----------------------------------- */
  function save(j: Job, b: HTMLButtonElement) {
    const path = j.result_path;
    if (!path) return;
    const ext = path.slice(path.lastIndexOf('.'));
    b.disabled = true;
    db.storage
      .from('results')
      .download(path)
      .then((r) => {
        const a = el('a');
        const u = URL.createObjectURL(ok(r));
        a.href = u;
        a.download =
          (title(j)
            .replace(/[^\p{L}\p{N}]+/gu, ' ')
            .trim()
            .slice(0, 50)
            .trim() || 'picture') + ext;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => {
          URL.revokeObjectURL(u);
        }, 60000);
      })
      .catch(() => {
        b.textContent = 'Could not download, try again';
      })
      .then(() => {
        b.disabled = false;
      });
  }
  function copy(text: string, b: HTMLButtonElement) {
    navigator.clipboard.writeText(text).then(
      () => {
        b.textContent = 'Copied';
        setTimeout(() => {
          b.textContent = 'Copy';
        }, 2000);
      },
      () => {
        b.textContent = 'Select the text to copy it';
      },
    );
  }
  function cancel(j: Job, b: HTMLButtonElement) {
    b.disabled = true;
    db.from('jobs')
      .delete()
      .eq('id', j.id)
      .select('id')
      .then((r) => {
        /* No row back: the pod took it a moment earlier. */
        if (!r.error && r.data.length) {
          S.jobs = S.jobs.filter((x) => {
            return x.id !== j.id;
          });
          if (S.last === j.id) S.last = null;
          if (S.route.indexOf('item-') === 0) location.hash = '#library';
        }
        return refresh();
      });
  }
  function reuse(j: Job) {
    S.draft = { kind: 'describe', prompt: j.result_text || j.prompt || '' };
    if (S.route === 'picture') draw();
    else location.hash = '#picture';
  }
  function actions(j: Job) {
    const a = el('div', 'acts');
    if (j.status === 'queued')
      add(
        a,
        button('Cancel', 'line', (b) => {
          cancel(j, b);
        }),
      );
    if (j.status === 'done' && j.kind === 'propose')
      add(
        a,
        button('Make this picture', 'dark', () => {
          reuse(j);
        }),
        button('Copy', 'line', (b) => {
          copy(j.result_text || '', b);
        }),
      );
    if (j.status === 'done' && j.result_path)
      add(
        a,
        button('Download', 'dark', (b) => {
          save(j, b);
        }),
      );
    if (!busy(j) && j.kind === 'describe')
      add(
        a,
        button(
          j.status === 'failed' ? 'Try other words' : 'Use the words again',
          'line',
          () => {
            reuse(j);
          },
        ),
      );
    return a.childNodes.length ? a : null;
  }

  /* ---- sending work --------------------------------------------------- */
  function upload(file: Blob): Promise<string> {
    return shrink(file).then((blob) => {
      const ext =
        blob.type === 'image/png'
          ? '.png'
          : blob.type === 'image/webp'
            ? '.webp'
            : '.jpg';
      if (!S.user) throw new Error('You are signed out.');
      const path = S.user.id + '/' + crypto.randomUUID() + ext;
      return db.storage
        .from('uploads')
        .upload(path, blob, { contentType: blob.type || 'image/jpeg' })
        .then((r) => {
          ok(r);
          return path;
        });
    });
  }
  /* A photo straight off a camera is far bigger than any model reads. */
  function shrink(file: Blob): Promise<Blob> {
    if (file.size < 7e6) return Promise.resolve(file);
    return createImageBitmap(file)
      .then((bmp) => {
        const k = Math.min(1, 3840 / Math.max(bmp.width, bmp.height));
        const c = el('canvas');
        c.width = Math.round(bmp.width * k);
        c.height = Math.round(bmp.height * k);
        c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
        return new Promise<Blob>((done) => {
          c.toBlob(
            (b) => {
              done(b || file);
            },
            'image/jpeg',
            0.93,
          );
        });
      })
      .catch(() => {
        return file;
      });
  }
  function why(e: Problem): string {
    const m = (e && e.message) || '';
    if (e && e.code === '42501')
      return S.member && S.member.active
        ? 'The studio is not taking more work right now. You may have reached today’s limit of ' +
            S.member.daily_limit +
            '.'
        : 'This account is not allowed to make anything yet.';
    if (/fetch|network/i.test(m)) return 'No connection. Nothing was sent.';
    return 'That did not go through. ' + m;
  }
  function send(
    job: NewJob,
    source?: Blob | null,
    reference?: Blob | null,
  ): Promise<Job> {
    return Promise.all([
      source ? upload(source) : null,
      reference ? upload(reference) : null,
    ])
      .then((p) => {
        job.source_path = p[0];
        job.reference_path = p[1];
        return db.from('jobs').insert(job).select(COLS).single();
      })
      .then((r) => {
        const j: Job = ok(r);
        S.jobs.unshift(j);
        S.last = j.id;
        return j;
      });
  }

  /* ---- the picture page ------------------------------------------------ */
  interface Say {
    source?: string;
    reference?: string;
    prompt: string;
    hint: string;
  }
  const SAY: Record<Exclude<Kind, 'change'>, Say> = {
    describe: {
      prompt: 'What should it show?',
      hint: 'Portrait of a queen in a red and gold saree, soft forest light, gentle smile',
    },
    swap: {
      source: 'The picture',
      reference: 'The new character',
      prompt: 'Who is replaced? Only needed if there are several.',
      hint: 'Replace the man on the left',
    },
    swapkeep: {
      source: 'The picture with the outfit',
      reference: 'The new person',
      prompt: 'Who is replaced? Only needed if there are several.',
      hint: 'Replace the woman in the red saree',
    },
    propose: {
      source: 'The picture you like',
      prompt:
        'Something else in the same style? Leave empty to copy the picture.',
      hint: 'The same light and mood, but a lion by a river',
    },
  };
  function price(size: Size, id: string | undefined, pictures: number) {
    const m =
      models().filter((x) => {
        return x.id === id;
      })[0] || models()[0];
    const usd = m && m.usd && m.usd[size];
    return usd ? usd + (m.usd_ref || 0) * pictures : null;
  }
  /* The form's own fields, each with its real type. */
  interface Fields extends HTMLFormControlsCollection {
    kind: RadioNodeList;
    shape: RadioNodeList;
    size: RadioNodeList;
    source: HTMLInputElement;
    reference: HTMLInputElement;
    prompt: HTMLTextAreaElement;
    model: HTMLSelectElement;
  }
  function fields(f: HTMLFormElement) {
    return f.elements as Fields;
  }

  /* What reading a picture has cost here so far, on average: Claude is
     paid by the word, so there is no fixed price to show. */
  function reading() {
    const paid = S.jobs.filter((j) => {
      return j.kind === 'propose' && j.usd;
    });
    return paid.length
      ? paid.reduce((sum, j) => {
          return sum + Number(j.usd);
        }, 0) / paid.length
      : null;
  }
  function pictureView() {
    show('t-picture');
    const f = need<HTMLFormElement>('#make');
    const d = S.draft;
    S.draft = null;
    const kind = d ? d.kind : S.kind;
    need<HTMLInputElement>('#kinds input[value="' + kind + '"]').checked = true;
    if (d) S.words[kind] = d.prompt;
    let shown: Kind | '' = '';
    const x = fields(f);
    offer();

    function sync() {
      const k = x.kind.value as keyof typeof SAY;
      const say = SAY[k];
      S.kind = k;
      /* Each tool keeps its own words: a description typed for a new
         picture is no instruction for a swap. */
      if (shown !== k) x.prompt.value = S.words[k] || '';
      shown = k;
      all('[data-for]', f).forEach((n) => {
        n.hidden = (n.getAttribute('data-for') || '').split(' ').indexOf(k) < 0;
      });
      if (!models().length) need('#model-row').hidden = true;
      all('[data-label]', f).forEach((n) => {
        n.textContent = say[n.getAttribute('data-label') as keyof Say] || '';
      });
      x.prompt.placeholder = say.hint;
      x.prompt.rows = k === 'describe' ? 5 : 2;
      const usd =
        k === 'propose'
          ? reading()
          : price(
              x.size.value as Size,
              x.model.value,
              k === 'describe' ? 0 : 2,
            );
      need('#go').textContent =
        (k === 'propose' ? 'Write the prompt' : 'Make it') +
        (usd ? ', about ' + money(usd) : '');
    }
    x.prompt.addEventListener('input', () => {
      if (shown) S.words[shown] = x.prompt.value;
    });
    f.addEventListener('change', (e) => {
      need('#make-error').textContent = '';
      const t = e.target;
      if (t instanceof HTMLInputElement && t.type === 'file') preview(t);
      sync();
    });
    all('.drop', f).forEach((n) => {
      ['dragenter', 'dragover'].forEach((t) => {
        n.addEventListener(t, () => {
          n.classList.add('over');
        });
      });
      ['dragleave', 'drop'].forEach((t) => {
        n.addEventListener(t, () => {
          n.classList.remove('over');
        });
      });
    });
    f.addEventListener('submit', (e) => {
      e.preventDefault();
      const k = x.kind.value as Kind;
      const err = need('#make-error');
      const src = k !== 'describe' ? x.source.files?.[0] : null;
      const ref =
        k === 'swap' || k === 'swapkeep' ? x.reference.files?.[0] : null;
      const words = x.prompt.value.trim();
      err.textContent =
        k === 'describe' && !words
          ? 'Say what the picture should show.'
          : k !== 'describe' && !src
            ? 'Add the picture first.'
            : (k === 'swap' || k === 'swapkeep') && !ref
              ? 'Add a picture of who comes in.'
              : '';
      if (err.textContent) return;
      const opt: Options = {};
      if (k === 'describe') opt.shape = x.shape.value;
      if (k !== 'propose') {
        opt.size = x.size.value as Size;
        if (x.model.value) opt.model = x.model.value;
      }
      const go = need<HTMLButtonElement>('#go');
      go.disabled = true;
      go.textContent = src ? 'Sending the picture' : 'Sending';
      send({ kind: k, prompt: words || null, options: opt }, src, ref)
        .then(
          () => {
            last(true);
            schedule(1500);
          },
          (bad) => {
            err.textContent = why(bad);
          },
        )
        .then(() => {
          go.disabled = false;
          if (go.isConnected) sync();
        });
    });
    S.sync = sync;
    sync();
    last();
  }
  function preview(input: HTMLInputElement) {
    const box = input.parentElement!;
    const img = need<HTMLImageElement>('img', box);
    const f = input.files?.[0];
    if (img.src) URL.revokeObjectURL(img.src);
    img.hidden = !f;
    box.classList.toggle('has', !!f);
    if (f) img.src = URL.createObjectURL(f);
    else img.removeAttribute('src');
  }
  /* The models this pod can use, kept in step without losing the choice. */
  function offer() {
    const f = find<HTMLFormElement>('#make');
    if (!f) return;
    const s = fields(f).model;
    const ids = models()
      .map((m) => {
        return m.id;
      })
      .join();
    if (s.getAttribute('data-ids') === ids) return;
    const was = s.value;
    s.replaceChildren();
    models().forEach((m) => {
      const o = el('option', '', m.name + (m.note ? ' (' + m.note + ')' : ''));
      o.value = m.id;
      add(s, o);
    });
    s.setAttribute('data-ids', ids);
    if (was && ids.indexOf(was) >= 0) s.value = was;
  }
  function last(scroll = false) {
    const box = find('#last');
    if (!box) return;
    const j =
      S.jobs.filter((x) => {
        return x.id === S.last;
      })[0] || S.jobs[0];
    if (!j) return;
    const a = tile(j);
    a.classList.add('whole');
    a.lastElementChild?.remove();
    box.replaceChildren(a);
    add(box, actions(j));
    if (scroll && box.getBoundingClientRect().top > innerHeight * 0.8)
      box.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  /* ---- one piece of work ------------------------------------------------ */
  function itemView(id: string): void {
    const j = S.jobs.filter((x) => {
      return x.id === id;
    })[0];
    if (!j) {
      if (!/^[0-9a-f-]{36}$/.test(id)) return missing();
      view.replaceChildren();
      db.from('jobs')
        .select(COLS)
        .eq('id', id)
        .maybeSingle()
        .then((r) => {
          if (r.error || !r.data) return missing();
          S.jobs.push(r.data);
          if (S.route === 'item-' + id) itemView(id);
        });
      return;
    }
    const job = j;
    const box = el('div', 'item');
    const left = el('div', 'show');
    const side = el('div', 'side');
    if (j.status !== 'done') add(left, waiting(j));
    else if (j.kind === 'propose') add(left, el('p', 'prompt', j.result_text));
    else {
      const i = el('img', 'shown');
      i.alt = title(j);
      i.src = link(j.result_path) || link(j.thumb_path);
      add(left, i);
      if (!link(j.result_path))
        sign([j.result_path]).then(() => {
          if (link(job.result_path)) i.src = link(job.result_path);
        });
    }
    const long = title(j).length > 60;
    add(side, el('h1', '', long ? KIND[j.kind] : title(j)));
    if (long) add(side, words(title(j)));
    add(
      side,
      el(
        'p',
        'meta',
        KIND[j.kind] +
          ', ' +
          day(j.created_at) +
          (j.usd ? ', cost ' + money(+j.usd) : ''),
      ),
      actions(j),
    );
    if (j.status === 'done' && j.result_path) add(side, changeBox(j));
    view.replaceChildren(add(box, left, side));
  }
  /* A long description, folded so the buttons stay near the top. */
  function words(text: string) {
    const p = el('p', 'meta', text);
    if (text.length < 320) return p;
    p.classList.add('fold');
    return add(
      el('div'),
      p,
      button('Show all', 'link plainlink', (b) => {
        b.textContent = p.classList.toggle('fold') ? 'Show all' : 'Show less';
      }),
    );
  }
  function missing() {
    view.replaceChildren(el('h1', '', 'That is not in your library'));
    const a = el('a', 'link', 'Go to your library');
    a.href = '#library';
    add(view, a);
  }
  function changeBox(j: Job) {
    const f = el('form', 'changebox');
    const l = el('label');
    const t = el('textarea');
    const b = el('button', 'blue');
    const e = el('p', 'error');
    const o = j.options || {};
    const size = o.size || '1K';
    const usd = price(size, o.model, 1);
    const path = j.result_path;
    t.rows = 2;
    t.maxLength = 2000;
    t.placeholder = 'Make the light warmer';
    e.setAttribute('role', 'alert');
    const say = 'Change it' + (usd ? ', about ' + money(usd) : '');
    b.textContent = say;
    f.addEventListener('submit', (ev) => {
      ev.preventDefault();
      if (!t.value.trim()) {
        e.textContent = 'Say what should change.';
        return;
      }
      b.disabled = true;
      b.textContent = 'Sending';
      e.textContent = '';
      if (!path) return;
      const opt: Options = { size: size };
      if (
        o.model &&
        models().some((m) => {
          return m.id === o.model;
        })
      )
        opt.model = o.model;
      db.storage
        .from('results')
        .download(path)
        .then((r) => {
          return send(
            { kind: 'change', prompt: t.value.trim(), options: opt },
            ok(r),
          );
        })
        .then(
          (n) => {
            location.hash = '#item-' + n.id;
          },
          (bad) => {
            e.textContent = why(bad);
            b.disabled = false;
            b.textContent = say;
          },
        );
    });
    add(l, el('span', 'lbl', 'What should change?'), t);
    return add(f, l, b, e);
  }

  /* ---- which page -------------------------------------------------------- */
  function draw(): void {
    top_.hidden = !S.user;
    tell();
    if (!S.user) return login();
    const r = S.route;
    all('[data-nav]').forEach((a) => {
      const here =
        a.getAttribute('data-nav') ===
        (r.indexOf('item-') === 0 ? 'library' : r);
      if (here) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    });
    if (r === 'picture') return pictureView();
    if (r === 'library') {
      show('t-library');
      fill(need('#all'), S.jobs);
      const more = need<HTMLButtonElement>('#more');
      more.hidden = !S.more;
      more.addEventListener('click', () => {
        older(more);
      });
      return;
    }
    if (r.indexOf('item-') === 0) return itemView(r.slice(5));
    show('t-home');
    fill(need('#latest'), S.jobs.slice(0, 4));
  }
  function older(b: HTMLButtonElement) {
    const end = S.jobs[S.jobs.length - 1];
    b.disabled = true;
    db.from('jobs')
      .select(COLS)
      .order('created_at', { ascending: false })
      .lt('created_at', end.created_at)
      .limit(PAGE + 1)
      .then((r) => {
        let rows: Job[] = ok(r);
        S.more = rows.length > PAGE;
        rows = rows.slice(0, PAGE);
        return sign(
          rows.map((j) => {
            return j.thumb_path;
          }),
        ).then(() => {
          S.jobs = S.jobs.concat(rows);
          rows.forEach((j) => {
            add(need('#all'), tile(j));
          });
          b.hidden = !S.more;
        });
      })
      .then(undefined, () => {})
      .then(() => {
        b.disabled = false;
      });
  }
  function go() {
    const r = location.hash.slice(1) || 'home';
    if (r !== S.route && S.route) window.scrollTo(0, 0);
    S.route = r;
    draw();
    if (S.user) schedule(300);
  }

  /* New facts, put on the page without disturbing what is being typed. */
  function repaint() {
    tell();
    const now = JSON.stringify([
      awake(),
      S.jobs.map((j) => {
        return j.id + j.status;
      }),
    ]);
    const same = now === S.seen;
    S.seen = now;
    if (S.route === 'picture') {
      offer();
      const go = find<HTMLButtonElement>('#go');
      if (S.sync && go && !go.disabled) S.sync();
      if (!same) last();
      return;
    }
    if (same) return;
    const t = find<HTMLTextAreaElement>('textarea', view);
    if (S.route.indexOf('item-') === 0 && t && t.value) return;
    if (S.route === 'library') fill(need('#all'), S.jobs);
    else draw();
  }
  function refresh(): Promise<void> {
    clearTimeout(S.timer);
    if (!S.user) return Promise.resolve();
    return load()
      .then(repaint, (e: Problem) => {
        notice.textContent =
          /relation|schema cache|does not exist|permission denied/i.test(
            e.message || '',
          )
            ? 'The database is not set up yet. Run setup/website.sql in Supabase.'
            : 'No connection. Trying again.';
        notice.className = 'notice bad';
        notice.hidden = false;
      })
      .then(() => {
        schedule(S.jobs.some(busy) ? 4000 : 25000);
      });
  }
  function schedule(ms: number) {
    clearTimeout(S.timer);
    S.timer = window.setTimeout(() => {
      if (document.hidden) return schedule(2000);
      refresh();
    }, ms);
  }

  /* ---- signing in ---------------------------------------------------------- */
  function login() {
    show('t-login');
    const f = need<HTMLFormElement>('#login');
    const x = f.elements as HTMLFormControlsCollection & {
      email: HTMLInputElement;
      password: HTMLInputElement;
    };
    f.addEventListener('submit', (e) => {
      e.preventDefault();
      const b = need<HTMLButtonElement>('button', f);
      const err = need('.error', f);
      b.disabled = true;
      err.textContent = '';
      db.auth
        .signInWithPassword({
          email: x.email.value.trim(),
          password: x.password.value,
        })
        .then((r) => {
          if (!r.error) return;
          b.disabled = false;
          err.textContent =
            r.error.code === 'invalid_credentials'
              ? 'That email and password do not match.'
              : r.error.code === 'email_not_confirmed'
                ? 'This account is not confirmed yet. Confirm it in Supabase, under Authentication.'
                : why(r.error);
        });
    });
  }
  byId('signout').addEventListener('click', () => {
    db.auth.signOut({ scope: 'local' });
  });
  window.addEventListener('hashchange', go);

  /* Supabase asks that nothing be awaited inside this callback. */
  db.auth.onAuthStateChange((_, session) => {
    const user = session ? session.user : null;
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
    setTimeout(() => {
      if (!S.user) return draw();
      top_.hidden = false;
      refresh().then(draw);
    }, 0);
  });
})();
