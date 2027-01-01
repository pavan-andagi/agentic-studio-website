/* The studio, signed in. TypeScript: the build turns this file into
   studio.js, and stops if anything below does not fit together.

   This page never talks to the pod. It adds a row to a table and puts
   files in a folder; the pod, when it is awake, comes looking. What a
   signed-in person may see or add is decided by the rules in the
   database (setup/website.sql in the studio's repo), not by this file.

   Which picture models there are, and what they cost, comes from the pod
   too, so a new model needs no change here.

   How it runs: draw() shows a page, refresh() asks for news again and
   again, repaint() puts the news on the page, and send() makes a job.
   A film is a job like any other; filmState() puts in words how far it is.
   In VS Code, hold the mouse over any function name to read what it
   does. */

/**
 * What a job makes. `describe`: a picture from words. `swap`: a new character.
 * `swapkeep`: same outfit, new person. `change`: one thing changed. `propose`:
 * read a picture and write its prompt. `film`: a whole video.
 */
type Kind =
  | 'describe'
  | 'swap'
  | 'swapkeep'
  | 'change'
  | 'propose'
  | 'film'
  | 'talk';
/** Where a job is: waiting, being made, finished, or did not work. */
type Status = 'queued' | 'running' | 'done' | 'failed';
/** Picture sizes. The page calls them Normal, Large and 4K. */
type Size = '1K' | '2K' | '4K';

/** The choices sent along with a job. The `?` means it may be left out. */
interface Options {
  size?: Size;
  shape?: string;
  model?: string;
  engine?: string;
  /** The Claude model that writes a film. */
  writer?: string;
  speech?: string;
  style?: string;
  title?: string;
  /**
   * `picture` when the film starts from one picture instead of a story, `swap`
   * when somebody else is put into a video that exists.
   */
  start?: string;
  /** `free` for the models on the pod's own graphics card. */
  tier?: string;
  /** Where to end: only pictures, a film, or a film with sound. */
  until?: string;
  /** Where camera moves come from: a Blender drawing, or the words. */
  moves?: string;
  /** How much Claude checks before the owner sees it. */
  review?: string;
  /** The size it is filmed in, and the size it is enlarged to. */
  detail?: string;
  finish?: string;
  seconds?: number;
  fps?: number;
  /** A picture that talks: whose voice, in which language, and how. */
  voice?: string;
  language?: string;
  how?: string;
}

/** One of the nine steps a film goes through, and how far it is. */
interface Step {
  id: string;
  is: 'done' | 'now' | 'later' | 'skipped';
}

/**
 * How far a film is, as the pod last wrote it down. `waiting` means that the
 * studio has a question for its owner.
 */
interface Progress {
  project: string;
  state: 'starting' | 'working' | 'waiting' | 'stopped' | 'broken' | 'done';
  stage: string | null;
  note: string;
  stages: Step[];
  usd?: number;
  /** What was spent, for each kind: `claude`, `image`, `video`, `audio`. */
  costs?: Record<string, number>;
  /** Calls whose price the studio does not know. */
  unpriced?: number;
  /** What filming the script will still cost. */
  ahead?: { seconds: number; usd: number };
  /** The pictures that still have to be drawn, and what they cost. */
  draw?: { names: string[]; usd: number };
  /** The id of the question that is open, while `state` is `waiting`. */
  ask?: string;
  /** The file with what the steps made, see `Made`. */
  made?: string;
  /**
   * The finished film in S3. `wait` while it is on its way there, `why` when
   * that did not work.
   */
  film?: { key?: string; bytes?: number; wait?: boolean; why?: string };
  /** The film as it was before a change, the oldest first. */
  versions?: { key?: string; bytes?: number }[];
}

/** The links to a finished film, from /api/film. They work for an hour. */
interface Film {
  watch: string;
  download: string;
  /** When they were made, to ask for new ones in time. */
  at: number;
}

/**
 * What the steps of a film have made so far. `words` holds, for each step, the
 * texts by title, the newest last.
 */
interface Made {
  words: Record<string, Record<string, string>>;
  pictures: { stage: string; name: string; path: string }[];
  ask?: Ask | null;
}

/** An answer the studio offers. `send` goes back to it as it is. */
interface Say {
  send: string;
  is: 'approve' | 'pay' | 'right' | 'rest' | 'again' | 'without' | 'redo';
  usd?: number | null;
}

/** Somebody in the owner's video, or a place in it. */
interface Seen {
  /** `P1`, `P2` for people and animals, `B1`, `B2` for places. */
  id: string;
  who: string;
  /** From and to, in seconds. */
  seen: [number, number][];
  path?: string;
}

/** Everybody in a video, for the question who is replaced by whom. */
interface Who {
  seconds: number;
  /** How many can be changed in one part. */
  most: number;
  people: Seen[];
  places: Seen[];
  stretches: { from: number; to: number; people: string[]; place?: string }[];
  /** `second` is the price of one second, `least` the shortest that is paid. */
  engines: { id: string; name: string; second: number | null; least: number }[];
}

/** What the owner chose for one of them. The file is uploaded at the end. */
interface Chosen {
  file?: File;
  url?: string;
  name?: string;
  words?: string;
}

/**
 * A question of the studio: a text, things to look at, and the answers it
 * takes. `picks` is filled when one of several has to be chosen.
 */
interface Ask {
  id: string;
  stage: string;
  kind: string;
  title: string;
  text: string;
  picks: { n: number; title?: string; text?: string }[];
  says: Say[];
  /** The shots it is about, when a change has to name one. */
  shots: string[];
  files: {
    kind: 'image' | 'video' | 'audio';
    name: string;
    n: number | null;
    path?: string;
  }[];
  /** Only for the question who is replaced by whom. */
  who?: Who;
}

/** The owner's answer, on its way to the pod. */
interface Answer {
  id: string;
  send: string;
  shot?: string;
  text?: string;
  /** Only for the question who is replaced by whom. */
  picks?: { id: string; name?: string; words?: string; path?: string }[];
  engine?: string;
  model?: string;
}

/**
 * One row of the jobs table, as this page may read it. The `| null` means the
 * box can be empty, such as `result_path` before the picture is made.
 */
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
  progress: Progress | null;
  wish: 'stop' | 'go' | 'change' | null;
  answer: Answer | null;
}

/**
 * What the page sends to create a job. The database fills in the rest: id,
 * time, owner and status.
 */
interface NewJob {
  kind: Kind;
  prompt: string | null;
  options: Options;
  source_path?: string | null;
  reference_path?: string | null;
  script?: string;
  pictures?: { name: string; path: string }[];
}

/**
 * A picture model the pod can use, with its price for each size. `usd_ref` is
 * added for every picture sent along.
 */
interface Model {
  id: string;
  name: string;
  note: string;
  usd: Partial<Record<Size, number>>;
  usd_ref: number;
}

/** What the pod offers for a film: who films it, languages and looks. */
interface FilmOffer {
  engines: {
    id: string;
    name: string;
    usd_second: number | null;
    /** The price when a shot starts on a picture. */
    usd_start?: number | null;
    /** `blender`, `words` or both. */
    moves?: string[];
  }[];
  /** The models on the pod itself, or `null` if there are none. */
  free?: { moves: string[] } | null;
  /** The models that can put somebody else into a video, or nothing. */
  swap?: { id: string }[] | null;
  /** Can it enlarge a film to 1080p or 4K? */
  enlarge?: boolean;
  /** Is ComfyUI running? Free models and enlarging need it. */
  gpu?: boolean;
  outs?: string[];
  sizes?: string[];
  seconds?: number[];
  fps?: number[];
  usual?: { size: string; seconds: number; fps: number; review: string };
  languages: Record<string, string>;
  styles: string[];
  /** The Claude models that can write it, and what a usual film costs. */
  writers?: { id: string; name: string; note: string; usd: number | null }[];
  /** The size a character is drawn in. A place is drawn in 1K. */
  sheet?: Size;
}

/** What the pod last said about itself: when it was awake, and its models. */
interface Studio {
  seen_at: string | null;
  catalog: {
    image_models?: Model[];
    film?: FilmOffer | null;
    talk?: TalkOffer | null;
  } | null;
}

/** What the pod can do for a picture that talks. */
interface TalkOffer {
  models: { id: string; name: string; note: string; usd_second: number }[];
  /** `{"George": "man, older, warm, British"}` */
  voices: Record<string, string>;
  languages: Record<string, string>;
  /** The longest and the shortest it can be, in seconds. */
  most: number;
  least: number;
  /** How many letters are said in a second, about. */
  letters: number;
}

/** What this account may do: is it allowed, and how many jobs a day. */
interface Member {
  active: boolean;
  daily_limit: number;
}

/** What somebody has to spend, and what every price is multiplied by. */
interface Money {
  pays: boolean;
  /** The owner: may invite, and sees everybody. */
  boss: boolean;
  rate: number;
  left: number | null;
  /** Set aside for work that was approved and is not finished. */
  held: number | null;
  given: { at: string; usd: number; why: string }[];
}

/** What the website says about paying by card (api/pay.ts). */
interface Pay {
  open: boolean;
  /** False while Stripe is in its test mode. */
  live: boolean;
  /** Charged in steps of so many dollars, and never more than `most`. */
  step: number;
  most: number;
  card: { brand: string; last4: string } | null;
}

/** What the owner sees of everybody. */
interface People {
  margin: number;
  welcome: number;
  people: {
    id: string;
    email: string;
    active: boolean;
    pays: boolean;
    boss: boolean;
    /** May pay while Stripe is in test mode. */
    tester: boolean;
    /** What they have paid by card, in real money. */
    paid: number;
    left: number;
    jobs: number;
    /** What their work cost the owner, and what was taken for it. */
    cost: number;
    charged: number;
    last: string | null;
  }[];
  invites: { code: string; note: string; until: string }[];
}

/** The parts of an error that this page looks at. */
interface Problem {
  message?: string;
  code?: string;
  details?: string | null;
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
    'id,created_at,kind,prompt,options,status,result_path,thumb_path,result_text,error,usd,progress,wish,answer';
  const PAGE = 24;

  /**
   * Everything the page knows at this moment. There is one of these, called
   * `S`, and every function reads from it or writes to it.
   */
  interface State {
    user: { id: string } | null;
    member: Member | null;
  money: Money | null;
  pay: Pay | null;
  /** Fills in what the pod offers, on the page with the voices. */
  priced: (() => void) | null;
  /** The button that was pressed last, to press it again after paying. */
  pressed: HTMLButtonElement | null;
    studio: Studio | null;
    jobs: Job[];
    more: boolean;
    route: string;
    timer: number;
    links: Record<string, { url: string; until: number }>;
    /** Since when a film has been waiting for the studio to wake up. */
    since: Record<string, number>;
    /** Jobs that wait for a pod, and how many are before each. */
    line: Record<string, number>;
    /** What is typed but not sent, for each tool and each question. */
    words: Record<string, string>;
    last: string | null;
    seen: string;
    kind: Kind;
    draft: { kind: Kind; prompt: string } | null;
    sync: (() => void) | null;
    version: string;
  /** The public address of this website, if it is known. */
  site: string;
    looked: number;
    made: Record<string, Made>;
    films: Record<string, Film>;
    open: Record<string, boolean>;
    /** Who replaces whom, while the owner is still choosing. */
    picks: Record<string, Record<string, Chosen>>;
  }
  const S: State = {
    user: null,
    member: null,
    money: null,
    pay: null,
    priced: null,
    pressed: null,
    studio: null,
    jobs: [],
    more: false,
    route: '',
    timer: 0,
    links: {},
    line: {},
    since: {},
    words: {},
    last: null,
    seen: '',
    kind: 'describe',
    draft: null,
    sync: null,
    version: '',
    site: '',
    looked: 0,
    made: {},
    films: {},
    open: {},
    picks: {},
  };

  /* ---- small helpers ---------------------------------------------- */
  /**
   * Finds an element by its id. Stops with an error if it is missing.
   * @param id The id, without the `#`.
   */
  function byId(id: string): HTMLElement {
    const n = document.getElementById(id);
    if (!n) throw new Error('studio.html has no #' + id);
    return n;
  }

  /**
   * Finds the first element that matches, or gives back `null`. For things
   * that are only sometimes on the page.
   * @param q What to look for, written like CSS: `'#go'` or `'.tip'`.
   * @param root Where to look. The whole page if left out.
   */
  function find<T extends Element = HTMLElement>(
    q: string,
    root: ParentNode = document,
  ): T | null {
    return root.querySelector<T>(q);
  }

  /**
   * Like `find`, but for things that must be there: it never gives back
   * `null`, it stops with an error instead.
   * @param q What to look for, written like CSS.
   * @param root Where to look. The whole page if left out.
   */
  function need<T extends Element = HTMLElement>(
    q: string,
    root: ParentNode = document,
  ): T {
    const n = find<T>(q, root);
    if (!n) throw new Error('nothing on the page matches ' + q);
    return n;
  }

  /**
   * Finds every element that matches. An empty list if there are none.
   * @param q What to look for, written like CSS.
   * @param root Where to look. The whole page if left out.
   */
  function all(q: string, root: ParentNode = document): HTMLElement[] {
    return Array.from(root.querySelectorAll<HTMLElement>(q));
  }

  /**
   * Makes a new element. It is not on the page until `add` puts it there.
   * TypeScript knows the type from the tag: `el('img')` has `.src`, `el('p')`
   * has not.
   * @param tag The HTML tag, such as `'div'` or `'img'`.
   * @param cls Its CSS class or classes.
   * @param text The text inside it.
   */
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

  /**
   * Puts elements inside another one, in order, and skips empty ones. That
   * allows `add(box, maybe && something)`.
   * @param parent The element they go into. It is also given back.
   */
  function add<T extends Element>(
    parent: T,
    ...children: (Node | null | undefined)[]
  ): T {
    children.forEach((c) => {
      if (c) parent.appendChild(c);
    });
    return parent;
  }

  /**
   * Makes a button that does something when clicked.
   * @param text The words on it.
   * @param cls Its look: `'blue'`, `'dark'` or `'line'`.
   * @param fn What to do. It receives the button, so it can change it.
   */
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

  /**
   * Changes the page: takes a `<template>` out of studio.html and puts a copy
   * of it on the screen, in place of what was there.
   * @param id The template's id, such as `'t-library'`.
   */
  function show(id: string) {
    const t = byId(id) as HTMLTemplateElement;
    view.replaceChildren(t.content.cloneNode(true));
  }

  /**
   * Opens an answer from Supabase. Every answer holds `data` and `error`. If
   * there is an error it is thrown, otherwise the data comes back.
   */
  function ok<T>(r: { data: T; error: unknown }): NonNullable<T> {
    if (r.error) throw r.error;
    return r.data as NonNullable<T>;
  }

  /**
   * Writes the price of something the studio made or can make: 0.0336 becomes
   * `$0.04`. The studio knows what it pays itself. Somebody who pays for it
   * sees the price with the margin on top, the same that is taken.
   */
  function money(usd: number) {
    const all_ = usd * (S.money ? S.money.rate : 1);
    /* Up to the next cent: never cheaper than it turns out to be. */
    return '$' + (Math.ceil(all_ * 100 - 0.01) / 100).toFixed(2);
  }

  /** Writes an amount that is exactly what it says, like a balance. */
  function dollars(usd: number) {
    const cents = Math.floor(Math.abs(usd) * 100 + 0.01) / 100;
    return (usd < 0 && cents ? '-$' : '$') + cents.toFixed(2);
  }

  /**
   * Is this job still waiting or being made? A film that is waiting for an
   * answer, or was stopped, is not: nothing happens until its owner acts.
   */
  function busy(j: Job) {
    if (j.status === 'queued') return true;
    if (j.progress && j.progress.film && j.progress.film.wait) return true;
    if (j.status !== 'running') return false;
    if (j.kind !== 'film' || !j.progress || j.wish || answered(j)) return true;
    return j.progress.state === 'starting' || j.progress.state === 'working';
  }

  /** Was the open question answered, and the pod has not read it yet? */
  function answered(j: Job) {
    return !!(j.answer && j.progress && j.answer.id === j.progress.ask);
  }

  /** Is this a film whose owner has a question to answer? */
  function asking(j: Job) {
    return (
      j.kind === 'film' &&
      j.status === 'running' &&
      !!j.progress &&
      j.progress.state === 'waiting' &&
      !j.wish &&
      !answered(j)
    );
  }

  /**
   * Writes a date the way the visitor's own language does, such as `December
   * 26`.
   */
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
    film: 'Film',
    talk: 'Talking picture',
  };
  /** Was a video read for it, and not a picture? */
  function fromClip(j: Job) {
    return !!j.options && j.options.start === 'clip';
  }

  /**
   * The name to show for a job: the words that were typed, or a standard name
   * if there were none.
   */
  function title(j: Job): string {
    if (j.options && j.options.title) return j.options.title;
    if (j.prompt) return j.prompt;
    if (j.kind === 'film') return 'Film from a script';
    if (j.kind === 'talk') return 'A picture that talks';
    if (j.kind === 'swap') return 'A new character';
    if (j.kind === 'swapkeep') return 'Same outfit, new person';
    if (j.kind === 'propose')
      return fromClip(j) ? 'Script from a video' : 'Prompt from a picture';
    return 'Picture';
  }

  /* ---- is the studio awake? ----------------------------------------- */
  /**
   * Is the pod on? It leaves a note every 30 seconds. No note for two and a
   * half minutes means it is off.
   */
  function awake() {
    return !!(
      S.studio &&
      S.studio.seen_at &&
      Date.now() - new Date(S.studio.seen_at).getTime() < 150000
    );
  }

  /**
   * What happens while the studio is asleep and this job needs it. A machine
   * is asked for by itself. When that takes long, there is probably none.
   */
  function waking(j: Job) {
    const from =
      j.status === 'queued'
        ? new Date(j.created_at).getTime()
        : (S.since[j.id] = S.since[j.id] || Date.now());
    const m = (Date.now() - from) / 60000;
    return m < 15
      ? 'A machine is being made ready for it. This usually takes 5 to 10 minutes.'
      : 'This takes longer than usual. Perhaps no machine is free right now. Your work is safe, and the studio keeps trying.';
  }

  /**
   * The picture models the pod offers. An empty list if it has never been on.
   */
  function models(): Model[] {
    return (
      (S.studio && S.studio.catalog && S.studio.catalog.image_models) || []
    );
  }

  /**
   * Fills the coloured bar at the top: studio asleep, or account not allowed.
   * Hides the bar when there is nothing to say.
   */
  function tell() {
    let text = '';
    let bad = false;
    /* Nothing known yet: whatever is being said about that stays. */
    if (S.user && !S.member) return;
    if (S.user && S.member && !S.member.active) {
      text = 'This account is not allowed to make anything yet.';
      bad = true;
    } else if (S.money && S.money.pays && S.money.left! <= 0) {
      text =
        S.money.held! > 0
          ? 'All of your balance is set aside for the work that is running.'
          : 'Your balance is used up. What you made stays here, and nothing new starts.';
    } else if (S.user && S.member && !awake()) {
      const b = S.jobs.filter(busy);
      text = b.length
        ? 'The studio is waking up. ' + waking(b[b.length - 1])
        : 'The studio is asleep. Send your work anyway, it starts when the studio is awake.';
    }
    notice.textContent = text;
    notice.hidden = !text;
    notice.className = 'notice' + (bad ? ' bad' : '');
  }

  /* ---- reading ------------------------------------------------------ */
  /**
   * Asks Supabase for the newest jobs, the pod's note and this account's
   * rights, all at the same time, and keeps the answers in `S`. It asks for
   * one job more than it shows, to know if there are older ones.
   */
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
      db.rpc('my_money'),
    ]).then((r) => {
      const rows: Job[] = ok(r[0]);
      S.more = rows.length > n;
      S.jobs = rows.slice(0, n);
      S.studio = ok(r[1]) || null;
      S.member = ok(r[2]) || { active: false, daily_limit: 0 };
      /* Before website.sql is run again there is no such thing as money. */
      S.money = r[3].error ? null : r[3].data;
      return Promise.all([
        inLine(),
        sign(
          S.jobs.map((j) => {
            return j.thumb_path;
          }),
        ),
      ]).then(() => {});
    });
  }

  /**
   * Asks how many jobs of other people are before yours. Only while something
   * is waiting or being made. Without an answer the page does not name a
   * number, which is no reason to show an error.
   */
  function inLine(): PromiseLike<void> {
    if (!S.jobs.some(busy)) {
      S.line = {};
      return Promise.resolve();
    }
    return db.rpc('line').then((r) => {
      S.line = r.error || !r.data ? {} : r.data;
    });
  }

  /**
   * Where a waiting job is in the line, in words. `Next in line` when nobody
   * is before it, or when that is not known.
   */
  function place(j: Job) {
    const n = S.line[j.id];
    return n ? n + ' before you in line' : 'Next in line';
  }

  /**
   * Gets links for private files. A link works for an hour. Links that still
   * have ten minutes or more are used again.
   * @param paths Where the files are in the `results` folder.
   */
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

  /** The link for a file that `sign` already fetched, or empty text. */
  function link(p: string | null) {
    return p && S.links[p] ? S.links[p].url : '';
  }

  /* ---- a piece of work, small --------------------------------------- */
  /**
   * The box shown in place of a picture that is not there: next in line,
   * drawing, waiting for the studio, or what went wrong.
   */
  function waiting(j: Job) {
    const w = el('div', 'wait' + (j.status === 'failed' ? ' bad' : ''));
    if (j.status === 'failed')
      return add(
        w,
        el('span', '', j.error || 'The studio could not finish this one.'),
      );
    if (j.kind === 'film' && j.status === 'running') {
      if (busy(j) && awake()) add(w, el('i'));
      return add(w, el('span', '', filmState(j).text));
    }
    if (j.status === 'running' || awake()) add(w, el('i'));
    return add(
      w,
      el(
        'span',
        '',
        j.status === 'running'
          ? j.kind === 'propose'
            ? fromClip(j)
              ? 'Watching the video, a few minutes'
              : 'Reading the picture'
            : j.kind === 'talk'
              ? 'Making it talk, 5 to 15 minutes'
              : 'Drawing'
          : awake()
            ? place(j)
            : 'Getting a machine ready',
      ),
    );
  }

  /**
   * One piece of work as a small card, for the home page and the library. A
   * click on it opens the item page.
   */
  function tile(j: Job) {
    const a = el('a', 'tile');
    a.href = '#item-' + j.id;
    const film = j.kind === 'film' && j.status !== 'queued';
    if (film ? !link(j.thumb_path) : j.status !== 'done') add(a, waiting(j));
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
        bad ? 'bad' : asking(j) ? 'turn' : '',
        bad
          ? 'Did not work'
          : film && j.status === 'running'
            ? 'Film, ' + filmState(j).text.toLowerCase()
            : (KIND[j.kind] || '') + (busy(j) ? '' : ', ' + day(j.created_at)),
      ),
    );
  }

  /**
   * Fills a grid with cards, or says that there is nothing yet.
   * @param box The grid. What was in it is removed first.
   */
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
  /**
   * Downloads the full picture, or the script. The file gets the
   * job's own words as its name.
   * @param b The button, switched off while it works.
   */
  function save(j: Job, b: HTMLButtonElement) {
    const path = j.result_path;
    if (!path) return;
    const ext = path.slice(path.lastIndexOf('.'));
    const name =
      (title(j)
        .replace(/[^\p{L}\p{N}]+/gu, ' ')
        .trim()
        .slice(0, 50)
        .trim() || 'picture') + ext;
    b.disabled = true;
    b.textContent = 'Downloading';
    /* A real address that says "this is a file to keep". Phones, and the
       browsers inside chat apps, often ignore a file made in the page. */
    db.storage
      .from('results')
      .createSignedUrls([path], 600, { download: name })
      .then((r) => {
        const x = ok(r)[0];
        if (!x || !x.signedUrl) throw new Error('no link');
        const a = el('a');
        a.href = x.signedUrl;
        document.body.appendChild(a);
        a.click();
        a.remove();
        b.textContent = fromClip(j) ? 'Download the script' : 'Download';
      })
      .catch(() => {
        b.textContent = 'Could not download, try again';
      })
      .then(() => {
        b.disabled = false;
      });
  }

  /** Copies text, and says so on the button for two seconds. */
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

  /**
   * Takes back a job that nobody has started. If the pod took it a moment
   * earlier, the database refuses and the job goes on.
   */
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

  /** Is there nothing being done to it, so that it can be deleted? */
  function rests(j: Job) {
    if (j.progress && j.progress.film && j.progress.film.wait) return false;
    return (
      j.status === 'done' ||
      j.status === 'failed' ||
      (j.kind === 'film' && j.status === 'running' && !busy(j))
    );
  }

  /** Shows what went wrong in the bar at the top. */
  function trouble(text: string) {
    notice.textContent = text;
    notice.className = 'notice bad';
    notice.hidden = false;
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  /** The Delete button. It asks once more, in its own place. */
  function deleting(j: Job) {
    const box = el('span', 'acts');
    const first = () =>
      box.replaceChildren(
        button('Delete', 'line', () => {
          const yes = button('Delete for good', 'line danger', (b) => {
            b.disabled = true;
            b.textContent = 'Deleting';
            forget(j).catch((e: Error) => {
              first();
              trouble(e.message);
            });
          });
          box.replaceChildren(yes, button('Keep it', 'line', first));
          yes.focus();
        }),
      );
    first();
    return box;
  }

  /**
   * Deletes a piece of work with all its files. A film goes through this
   * website's own server, because its files are in S3; the rest is in
   * Supabase, and whose it is, is checked there.
   */
  async function forget(j: Job): Promise<void> {
    if (!S.user) throw new Error('You are signed out.');
    let uploads: string[] = [];
    if (j.kind === 'film') {
      const { data } = await db.auth.getSession();
      const r = await fetch('/api/film?id=' + j.id, {
        method: 'DELETE',
        headers: {
          Authorization: 'Bearer ' + (data.session?.access_token || ''),
        },
      });
      const got = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(got.error || 'It was not deleted.');
      uploads = got.uploads || [];
    } else {
      const r = await db.rpc('forget', { job: j.id });
      if (r.error) throw new Error(why(r.error));
      if (!r.data) throw new Error('It cannot be deleted at the moment.');
      uploads = r.data.uploads || [];
    }
    /* The row is gone, so nothing shows these any more. If this fails, only
       a little space is lost. */
    const home = S.user.id + '/' + j.id;
    const files = db.storage.from('results');
    try {
      const l = await files.list(home, { limit: 1000 });
      const old = (l.data || []).map((f) => home + '/' + f.name);
      if (old.length) await files.remove(old);
      if (uploads.length) await db.storage.from('uploads').remove(uploads);
    } catch {
      /* see above */
    }
    S.jobs = S.jobs.filter((x) => x.id !== j.id);
    if (S.last === j.id) S.last = null;
    if (S.route === 'item-' + j.id) location.hash = '#library';
    return refresh();
  }

  /**
   * Opens the picture page with these words already filled in. Nothing is sent
   * or paid.
   */
  function reuse(j: Job) {
    S.draft = { kind: 'describe', prompt: j.result_text || j.prompt || '' };
    if (S.route === 'picture') draw();
    else location.hash = '#picture';
  }

  /** Puts the script that was read from a video into the film form. */
  function remakeClip(j: Job, b: HTMLButtonElement) {
    b.disabled = true;
    db.storage
      .from('results')
      .download(j.result_path || '')
      .then((r) => ok(r).text())
      .then(
        (text: string) => {
          S.words.film = text;
          location.hash = '#video';
        },
        () => {
          b.disabled = false;
          trouble('The script could not be opened. Try again.');
        },
      );
  }

  /**
   * The buttons that fit a job right now: Cancel while it waits, Download when
   * it is done, and so on. `null` if there are none.
   */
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
        fromClip(j)
          ? button('Make this film', 'dark', (b) => {
              remakeClip(j, b);
            })
          : button('Make this picture', 'dark', () => {
              reuse(j);
            }),
        button('Copy', 'line', (b) => {
          copy(j.result_text || '', b);
        }),
      );
    if (j.status === 'done' && j.result_path)
      add(
        a,
        button(
          fromClip(j) ? 'Download the script' : 'Download',
          fromClip(j) ? 'line' : 'dark',
          (b) => {
            save(j, b);
          },
        ),
      );
    if (j.kind === 'film' && j.progress && j.progress.film?.key)
      add(
        a,
        button('Download the film', 'dark', (b) => {
          b.disabled = true;
          filmLinks(j)
            .then((f) => {
              /* The answer says "attachment", so the page stays open. */
              location.href = f.download;
            })
            .catch((e: Error) => trouble(e.message))
            .then(() => {
              b.disabled = false;
            });
        }),
      );
    if (j.kind === 'film' && j.status === 'running' && j.progress && !j.wish) {
      const s = j.progress.state;
      if (s === 'working' || s === 'waiting')
        add(
          a,
          button('Stop the film', 'line', (b) => {
            ask(j, 'stop', b);
          }),
        );
      if (s === 'stopped' || s === 'broken')
        add(
          a,
          /* Plain after a stop: going on is a choice then, not what is next. */
          button(
            s === 'broken' ? 'Try again' : 'Continue the film',
            s === 'broken' ? 'dark' : 'line',
            (b) => {
              ask(j, 'go', b);
            },
          ),
        );
    }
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
    if (rests(j)) add(a, deleting(j));
    return a.childNodes.length ? a : null;
  }

  /* ---- sending work --------------------------------------------------- */
  /**
   * Sends a picture to the private `uploads` folder, under this account's id.
   * Gives back where it was put.
   */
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

  /**
   * Makes a picture smaller if it is over 7 MB: at most 3840 pixels on the
   * long side. A photo straight off a camera is far bigger than any model
   * reads.
   */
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

  /**
   * Turns an error into a sentence for the visitor. `42501` is the database
   * saying "not allowed".
   */
  function why(e: Problem): string {
    const m = (e && e.message) || '';
    /* Not enough money. The database says how much is missing. */
    if (e && e.code === 'PT402') {
      short(e);
      return m;
    }
    if (e && e.code === '42501')
      return S.member && S.member.active
        ? 'The studio is not taking more work right now. You may have reached today’s limit of ' +
            S.member.daily_limit +
            '.'
        : 'This account is not allowed to make anything yet.';
    if (/fetch|network/i.test(m)) return 'No connection. Nothing was sent.';
    return 'That did not go through. ' + m;
  }

  /**
   * Creates a job: uploads its pictures first, then adds a row to the jobs
   * table (the POST you see under Network). The pod finds it there.
   * @param source The picture to work on, if there is one.
   * @param reference The new character or person, if there is one.
   */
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
  /** The labels and the example text of one picture tool. */
  interface Labels {
    source?: string;
    reference?: string;
    prompt: string;
    hint: string;
  }
  const SAY: Record<Exclude<Kind, 'change' | 'film' | 'talk'>, Labels> = {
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
  /**
   * Asks the pod to stop a film or to go on with it. The pod reads this
   * within seconds; what is already approved is kept.
   * @param wish `'stop'` or `'go'`.
   */
  function ask(j: Job, wish: 'stop' | 'go', b: HTMLButtonElement) {
    b.disabled = true;
    b.textContent = wish === 'stop' ? 'Stopping' : 'Starting';
    db.from('jobs')
      .update({ wish: wish })
      .eq('id', j.id)
      .then((r) => {
        return refresh().then(() => {
          if (r.error) {
            draw();
            trouble(why(r.error));
          }
        });
      });
  }

  /**
   * What one picture will cost, or `null` if the price is not known.
   * @param id The model. The first one if it is not found.
   * @param pictures How many pictures are sent along.
   */
  function price(size: Size, id: string | undefined, pictures: number) {
    const m =
      models().filter((x) => {
        return x.id === id;
      })[0] || models()[0];
    const usd = m && m.usd && m.usd[size];
    return usd ? usd + (m.usd_ref || 0) * pictures : null;
  }

  /** The picture form's own fields, each with its real type. */
  interface Fields extends HTMLFormControlsCollection {
    kind: RadioNodeList;
    shape: RadioNodeList;
    size: RadioNodeList;
    source: HTMLInputElement;
    reference: HTMLInputElement;
    prompt: HTMLTextAreaElement;
    model: HTMLSelectElement;
  }

  /**
   * The form's fields, with their types. `as` tells TypeScript to trust us
   * here: it does not check.
   */
  function fields(f: HTMLFormElement) {
    return f.elements as Fields;
  }

  /**
   * What reading a picture, or a video with this model, has cost so far, on
   * average. Claude is paid by how much it reads and writes, so there is no
   * fixed price.
   */
  function reading(clip = false, model = '') {
    const paid = S.jobs.filter((j) => {
      return j.kind === 'propose' &&
        fromClip(j) === clip &&
        (!clip || (j.options!.writer || '') === model) &&
        j.usd;
    });
    return paid.length
      ? paid.reduce((sum, j) => {
          return sum + Number(j.usd);
        }, 0) / paid.length
      : null;
  }

  /**
   * The Pictures page: shows the form and decides what happens when something
   * in it is chosen, typed, dropped or sent.
   */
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

    /**
     * Makes the form fit the chosen tool: which fields are visible, their
     * labels, and the price on the button. It lives inside `pictureView`,
     * because it uses that form.
     */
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
        n.textContent = say[n.getAttribute('data-label') as keyof Labels] || '';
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

  /**
   * Shows the picture that was just chosen, before it is sent.
   * @param input The file field it was chosen in.
   */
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

  /**
   * Fills the "Drawn by" list with the pod's models. Keeps the visitor's
   * choice, and does nothing if the list has not changed.
   */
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

  /**
   * Shows the newest job beside the form.
   * @param scroll Also bring it into view if it is far down, as on a phone.
   */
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

  /* ---- the video page -------------------------------------------------- */
  /** The nine steps of a film, in words. An unknown one shows its own name. */
  const STEP: Record<string, string> = {
    who: 'Who is replaced',
    trend: 'Idea',
    plan: 'Plan',
    script: 'Script',
    cast: 'Characters',
    images: 'Pictures',
    clips: 'Filming',
    finish: 'Look',
    render: 'Titles',
    audio: 'Sound',
  };

  /** The video form's own fields, each with its real type. */
  interface FilmFields extends HTMLFormControlsCollection {
    story: HTMLTextAreaElement;
    shape: RadioNodeList;
    speech: HTMLSelectElement;
    style: HTMLSelectElement;
    engine: HTMLSelectElement;
    writer: HTMLSelectElement;
    reader: HTMLSelectElement;
    model: HTMLSelectElement;
    start: RadioNodeList;
    tier: RadioNodeList;
    one: HTMLInputElement;
    clip: HTMLInputElement;
    until: HTMLSelectElement;
    moves: HTMLSelectElement;
    review: HTMLSelectElement;
    detail: HTMLSelectElement;
    finish: HTMLSelectElement;
    seconds: HTMLSelectElement;
    fps: HTMLSelectElement;
  }

  /** What a film can end as: its name in the list, and what that means. */
  const OUT: Record<string, [string, string]> = {
    images: [
      'Only the pictures, no film',
      'The studio draws the pictures of the shots. Nothing is filmed.',
    ],
    clips: ['The film, without sound', 'Filmed and joined together.'],
    finish: [
      'The film with the look on it',
      'The colours and texture of the look are put on the finished shots.',
    ],
    render: [
      'The film with the look and titles',
      'Titles and captions are drawn over the finished shots.',
    ],
    audio: [
      'The whole film, with sound',
      'With a voice, music and background sounds.',
    ],
  };

  /** How much Claude checks: its name in the list, and what that means. */
  const CHECK: Record<string, [string, string]> = {
    manual: ['Only before paying', 'You check every step yourself.'],
    plan: [
      'The plan of the shots too',
      'Before anything is drawn, Claude changes shots that the video model could not make. One extra question to Claude.',
    ],
    ai: [
      'The plan and every picture',
      'Claude also compares each picture with its description, and has wrong ones drawn again. One extra question for every picture.',
    ],
  };

  /** What the pod offers for films, or `null` if it cannot make any. */
  function films(): FilmOffer | null {
    return (S.studio && S.studio.catalog && S.studio.catalog.film) || null;
  }

  /**
   * Is this text a finished script? Then it says how many shots and seconds it
   * has, and its title. Anything else is a story in words, and gives `null`.
   */
  function script(
    text: string,
  ): {
    shots: number;
    seconds: number;
    title: string;
    /** The shots that start on a picture: their names, and what happens. */
    first: { id: string; what: string }[];
    /** `none` when the script has its own look, as one from a video does. */
    style: string;
    shape: string;
  } | null {
    if (text.trim()[0] !== '{') return null;
    try {
      const d = JSON.parse(text);
      if (!Array.isArray(d.shots) || !d.shots.length) return null;
      return {
        shots: d.shots.length,
        seconds: d.shots.reduce(
          (sum: number, x: { duration?: unknown }) =>
            sum + (Number(x && x.duration) || 0),
          0,
        ),
        title: String(d.title || '').slice(0, 80),
        first: d.shots
          .map((x: Record<string, unknown> | null, i: number) => ({
            id: String((x && x.id) || 's' + String(i + 1).padStart(2, '0')),
            what: String((x && (x.beat || x.motion_prompt)) || ''),
            on: x && x.start_from,
          }))
          .filter((x: { on: unknown }) => x.on !== 'previous_last_frame'),
        style: String(d.style || ''),
        shape: String(d.shape || ''),
      };
    } catch {
      return null;
    }
  }

  /**
   * Fills a list with choices, and keeps the one that was chosen.
   * @param first Which one is chosen while nobody has.
   */
  function choices(
    s: HTMLSelectElement,
    list: [string, string][],
    first?: string | null,
  ) {
    const was = s.value;
    const same = list.map((x) => x.join()).join('|');
    if (s.getAttribute('data-list') === same) return;
    s.setAttribute('data-list', same);
    s.replaceChildren();
    list.forEach((x) => {
      const o = el('option', '', x[1]);
      o.value = x[0];
      add(s, o);
    });
    const has = (v?: string | null) => list.some((x) => x[0] === v);
    if (has(was) && was) s.value = was;
    else if (has(first)) s.value = first!;
  }

  /** Can this engine start from a picture, or only follow a drawing? */
  function fromPicture(e: FilmOffer['engines'][0]) {
    return !!e.moves && e.moves.includes('words');
  }

  /**
   * What a second of film costs with this model. Starting on a picture has
   * its own price, because no drawing is sent along.
   */
  function second(e: FilmOffer['engines'][0], start: boolean) {
    return start && e.usd_start ? e.usd_start : e.usd_second;
  }

  /**
   * Puts what the pod offers into the video form, and hides what would change
   * nothing with the other choices: a free film has no paid model to choose,
   * and a film without shots has no camera.
   */
  function offerFilm() {
    const f = find<HTMLFormElement>('#film');
    if (!f) return;
    const x = f.elements as FilmFields;
    const o = films();
    const hide = (id: string, off: boolean) => {
      need('#' + id).hidden = off;
    };
    const usual = o && o.usual;

    /* A studio that was not updated yet sends none of the newer choices. */
    hide('more', !usual);
    hide('until-row', !usual);
    hide('tier-row', !o || !o.free || !o.engines.length);
    if (o && !o.free) x.tier.value = 'paid';
    if (o && o.free && !o.engines.length) x.tier.value = 'free';
    const free = x.tier.value === 'free';
    hide(
      'start-picture',
      !o || !usual || !(o.free || o.engines.some((e) => fromPicture(e))),
    );
    if (need('#start-picture').hidden && x.start.value === 'picture')
      x.start.value = 'story';
    const clip = x.start.value === 'clip';
    const one = x.start.value === 'picture';
    /** Shots that start on a picture of their own. */
    const own = !one && !!all('#shots .who.full').length;
    hide('clip-row', !clip);
    hide('film-only', clip);
    hide('film-price', clip);
    need('#story-label').textContent = clip
      ? 'What should be different? You can leave this empty.'
      : one
        ? 'What should move?'
        : 'What happens?';
    x.story.rows = clip ? 3 : 7;
    x.story.placeholder = clip
      ? 'The same scene, with a white horse in the snow.'
      : one
        ? 'The camera moves slowly closer. The lantern flickers in the wind.'
        : 'A giant, as high as a mountain, kneels before a queen by a river. The camera flies round him to his shoulder. Two shots, about 15 seconds.';
    hide('cast-row', one);
    hide('writer-row', one);
    const say: [string, string][] = clip
      ? [
          ['1. The studio watches it.', ' Every shot, the camera and the look.'],
          ['2. You get the script.', ' You can read it, copy it and download it.'],
          [
            '3. You decide.',
            ' "Make this film" puts it into this form. Nothing is filmed before that.',
          ],
        ]
      : [
          one
            ? [
                '1. The studio prepares.',
                ' Your picture, and your words for the video model.',
              ]
            : ['1. The studio writes.', ' Idea, plan, script and characters.'],
          [
            '2. You approve each step.',
            " The film's page shows you what was made and asks. Approve it, or say what to change.",
          ],
          [
            '3. It films the shots.',
            ' No shot is filmed before you approve.',
          ],
        ];
    ['one', 'two', 'three'].forEach((n, i) => {
      need('#step-' + n).replaceChildren(el('b', '', say[i][0]), say[i][1]);
    });
    hide('one-row', !one);
    need('#tier-hint').textContent = !free
      ? ''
      : o && !o.gpu
        ? 'The free models need ComfyUI, and it is not running on the pod now.'
        : 'Costs only the pod and Claude. It is slower, and the characters do not speak.';

    choices(
      x.engine,
      (o ? o.engines : [])
        /* If none is known to do it, as before the studio's first run after an
           update, all are shown: the studio itself says no before it costs. */
        .filter(
          (e) =>
            !(one || own) ||
            fromPicture(e) ||
            !o!.engines.some((n) => fromPicture(n)),
        )
        .map((e) => [
          e.id,
          e.name +
            (second(e, one || own)
              ? ', about ' + money(second(e, one || own)!) + ' a second'
              : ''),
        ]),
    );
    const d = one || clip ? null : script(x.story.value);
    choices(x.style, [
      ...(d && d.style === 'none'
        ? ([['none', 'As the script describes it']] as [string, string][])
        : []),
      ['', 'Like a real film'],
      ...(o ? o.styles : [])
        .filter((n) => n !== 'photographic')
        .map((n): [string, string] => [
          n,
          (n[0].toUpperCase() + n.slice(1)).replace(/_/g, ' '),
        ]),
    ]);
    choices(
      x.until,
      ((o && o.outs) || [])
        .filter(
          (u) =>
            OUT[u] &&
            ((x.style.value && x.style.value !== 'none') ||
              (u !== 'finish' && u !== 'render')) &&
            !(one && u === 'images'),
        )
        .map((u) => [u, OUT[u][0]]),
      'audio',
    );
    need('#until-hint').textContent = (OUT[x.until.value] || ['', ''])[1];
    const still = x.until.value === 'images';

    const speaks = o && !free && !one && !own ? Object.entries(o.languages) : [];
    choices(x.speech, [
      ['', 'No'],
      ...speaks.map(([id, name]): [string, string] => [id, 'Yes, in ' + name]),
    ]);
    hide('speech-row', !speaks.length || still);
    choices(
      x.writer,
      ((o && o.writers) || []).map((w) => [
        w.id,
        w.name +
          (w.note ? ', ' + w.note : '') +
          (w.usd ? ', about ' + money(w.usd) + ' a film' : ''),
      ]),
    );
    choices(
      x.reader,
      ((o && o.writers) || []).map((w) => [
        w.id,
        w.name + (w.note ? ', ' + w.note : ''),
      ]),
    );
    hide('reader-row', !clip || !x.reader.options.length);
    choices(
      x.model,
      models().map((m) => [m.id, m.name + ', ' + each(m, o)]),
    );
    hide('model-row', one);
    hide('engine-row', still);
    hide('paid-row', free || (one && still));

    /* ---- more choices ---- */
    const by = free
      ? o && o.free
      : o && o.engines.filter((e) => e.id === x.engine.value)[0];
    const moves = ((by && by.moves) || []).filter(
      (m) =>
        (!(one || own) || m === 'words') &&
        /* The lips follow a drawing, never the words alone. */
        !(x.speech.value && m === 'words' && by!.moves!.length > 1),
    );
    choices(
      x.moves,
      moves.map((m) => [
        m,
        m === 'blender'
          ? 'A drawing in Blender that you see first'
          : 'The words of the script',
      ]),
    );
    hide('moves-row', still || one || own || !moves.length);
    const name = free ? 'The free model' : (by as { name?: string })?.name;
    need('#moves-hint').textContent =
      x.moves.value === 'blender'
        ? 'The film follows the drawing.' +
          (moves.length < 2 ? ' ' + name + ' always needs one.' : '')
        : 'The video model reads the move and decides itself.' +
          (moves.length < 2 ? ' ' + name + ' cannot follow a drawing.' : '');
    choices(
      x.review,
      Object.keys(CHECK)
        .filter((k) => !(still && k === 'plan'))
        .map((k) => [
          k,
          k === 'manual' && (free || still) ? 'Nothing extra' : CHECK[k][0],
        ]),
      usual && usual.review,
    );
    need('#review-hint').textContent = (CHECK[x.review.value] || ['', ''])[1];
    hide('review-row', one);

    const wide = x.shape.value === 'wide';
    const quick = ['Draft, quickest', 'Medium', 'Full, slowest'];
    const sizes = (o && o.sizes) || [];
    choices(
      x.detail,
      sizes.map((z, i) => [
        z,
        (wide ? z.split('x').reverse() : z.split('x')).join(' × ') +
          (sizes.length === 3 ? ', ' + quick[i].toLowerCase() : ''),
      ]),
      usual && usual.size,
    );
    const enlarge = !!(o && o.enlarge && o.gpu);
    choices(x.finish, [
      ['', 'As filmed'],
      ...(enlarge
        ? ([
            ['1080p', '1080p'],
            ['4k', '4K, takes very long'],
          ] as [string, string][])
        : []),
    ]);
    need('#finish-hint').textContent =
      o && !still && !enlarge
        ? '1080p and 4K need ComfyUI, and it is not running on the pod now.'
        : '';
    if (o && !o.enlarge) need('#finish-hint').textContent = '';
    hide('film-size', still);
    need('#seconds-label').textContent = one ? 'How long?' : 'Longest shot';
    /* One picture is one shot of this length, so it starts with the short,
       cheap one. Otherwise it is only a limit. */
    if (x.seconds.getAttribute('data-for') !== x.start.value) {
      x.seconds.setAttribute('data-for', x.start.value);
      x.seconds.removeAttribute('data-list');
      x.seconds.replaceChildren();
    }
    choices(
      x.seconds,
      ((o && o.seconds) || []).map((n) => [String(n), n + ' seconds']),
      one ? '5' : usual && String(usual.seconds),
    );
    hide('film-time', still);
    choices(
      x.fps,
      ((o && o.fps) || []).map((n) => [String(n), String(n)]),
      usual && String(usual.fps),
    );
    hide('fps-row', !free);

    if (!clip) estimate();
    const go = need<HTMLButtonElement>('#film-go');
    if (go.textContent !== 'Sending') {
      go.disabled = !clip && !!S.studio && !o;
      const usd = reading(true, x.reader.value);
      go.textContent = clip
        ? 'Write the script' + (usd ? ', about ' + money(usd) : '')
        : 'Start the film';
    }
    if (S.studio && S.studio.seen_at && !o && !clip)
      need('#film-error').textContent =
        'This studio cannot make films yet. Update it and start it again.';
  }

  /** The price of one picture: a place, up to a character's large sheet. */
  function each(m: Model, o: FilmOffer | null) {
    const a = m.usd['1K'];
    const b = m.usd[(o && o.sheet) || '1K'];
    if (!a || !b) return 'price not known';
    return money(a) === money(b)
      ? money(a) + ' each'
      : money(a) + ' to ' + money(b) + ' each';
  }

  /**
   * Writes what a film will cost beside the form, for the models chosen in it.
   * Claude is what earlier films would have cost with that model, because how
   * much it will read and write is only known afterwards.
   */
  function estimate() {
    const x = need<HTMLFormElement>('#film').elements as FilmFields;
    const o = films();
    const d = script(x.story.value);
    const engine = o?.engines.filter((e) => e.id === x.engine.value)[0];
    const writer = o?.writers?.filter((w) => w.id === x.writer.value)[0];
    const model = models().filter((m) => m.id === x.model.value)[0];
    const free = x.tier.value === 'free';
    const still = x.until.value === 'images';
    const one = x.start.value === 'picture';
    const own = !one && !!all('#shots .who.full').length;
    const each_ =
      engine && second(engine, one || own || x.moves.value === 'words');
    const long = one ? Number(x.seconds.value) : d && d.seconds;
    const film = each_ && long && !free && !still ? each_ * long : null;
    const rows: [string, string][] = [];
    /* A film from one picture has no idea, plan or script to write. */
    if (!one)
      rows.push([
        'Claude, writing and checking',
        writer && writer.usd
          ? 'about ' + money(writer.usd)
          : 'shown as it is spent',
      ]);
    if (!one)
      rows.push([
        'Pictures of places and characters',
        free ? 'free' : model ? each(model, o) : 'shown as it is spent',
      ]);
    if (!still)
      rows.push([
        long ? 'Filming, ' + long + ' seconds' : 'Filming',
        free
          ? 'free'
          : film
            ? 'about ' + money(film)
            : each_
              ? money(each_) + ' a second'
              : 'price not known',
      ]);
    if (film && !one && writer && writer.usd)
      rows.push([
        'Together, without pictures',
        'about ' + money(film + writer.usd),
      ]);
    need('#film-price').replaceChildren(
      table(rows),
      el(
        'p',
        'hint',
        one
          ? ''
          : 'The studio draws one picture for every place, character and important thing that you add no picture of. After the plan, the film page lists them.',
      ),
    );
  }

  /** Rows of a name and a price. The last one is bold if it is a total. */
  function table(rows: [string, string][]) {
    const t = el('dl', 'costs');
    rows.forEach(([a, b]) => {
      const total = a.startsWith('Together') || a === 'Spent so far';
      add(
        t,
        add(el('div', total ? 'total' : ''), el('dt', '', a), el('dd', '', b)),
      );
    });
    return t;
  }

  /**
   * One empty place for a character: a picture and a name. Filling it adds
   * the next empty one, up to eight.
   * @param box Where the characters stand.
   */
  function character(box: HTMLElement) {
    const w = el('div', 'who');
    const l = el('label', 'drop');
    const i = el('input');
    const n = el('input');
    i.type = 'file';
    i.accept = 'image/jpeg,image/png,image/webp';
    const img = el('img');
    img.alt = '';
    img.hidden = true;
    n.type = 'text';
    n.maxLength = 60;
    n.placeholder = 'Name';
    n.setAttribute('aria-label', 'Name of the character');
    n.hidden = true;
    const away = button('Remove', 'link plainlink', () => {
      w.remove();
      if (!all('.who', box).some((x) => !x.classList.contains('full')))
        character(box);
    });
    away.hidden = true;
    i.addEventListener('change', () => {
      preview(i);
      const f = i.files?.[0];
      if (!f || w.classList.contains('full')) return;
      w.classList.add('full');
      n.hidden = away.hidden = false;
      /* "hanuman_360.png" is a good guess for "Hanuman". */
      const guess = f.name
        .replace(/\.[^.]*$/, '')
        .replace(/[_-]+/g, ' ')
        .replace(/\b(360|sheet)\b/gi, '')
        .trim();
      if (/^\p{L}[\p{L}\p{M} ]{1,30}$/u.test(guess))
        n.value = guess[0].toUpperCase() + guess.slice(1);
      if (all('.who', box).length < 8) character(box);
    });
    add(box, add(w, add(l, i, el('span', '', 'Add a picture'), img), n, away));
  }

  /** The Videos page: the form for a new film, and what happens on Start. */
  function videoView() {
    show('t-video');
    const f = need<HTMLFormElement>('#film');
    const x = f.elements as FilmFields;
    const box = need('#cast');
    const hint = need('#story-hint');
    const err = need('#film-error');
    const wrong = clipField(x.clip, err);
    character(box);
    x.story.value = S.words.film || '';
    let known = '';

    /**
     * One place for a picture for every shot of a pasted script. They stay
     * while the words are edited, and change only when the shots do.
     */
    function shots(d: ReturnType<typeof script>) {
      const row = need('#shots-row');
      const list = need('#shots');
      const now = d ? d.first.map((s) => s.id).join('|') : '';
      row.hidden = !now;
      if (now === known) return;
      known = now;
      list.replaceChildren();
      if (!d) return;
      /* What a script from a video says about itself, once. */
      if (d.shape) x.shape.value = d.shape === 'wide' ? 'wide' : 'tall';
      if (d.style === 'none') x.style.setAttribute('data-list', '');
      d.first.forEach((s, i) => {
        const w = el('div', 'who');
        const l = el('label', 'drop');
        const input = el('input');
        const img = el('img');
        input.type = 'file';
        input.accept = 'image/jpeg,image/png,image/webp';
        input.setAttribute('data-shot', s.id);
        input.setAttribute('aria-label', 'Picture for shot ' + (i + 1));
        img.alt = '';
        img.hidden = true;
        const away = button('Remove', 'link plainlink', () => {
          input.value = '';
          preview(input);
          w.classList.remove('full');
          away.hidden = true;
          offerFilm();
        });
        away.hidden = true;
        input.addEventListener('change', () => {
          preview(input);
          const has = !!input.files?.[0];
          w.classList.toggle('full', has);
          away.hidden = !has;
        });
        add(l, input, el('span', '', 'Shot ' + (i + 1)), img);
        const what = el('span', 'hint', s.what.slice(0, 60));
        what.title = s.what;
        add(list, add(w, l, what, away));
      });
    }

    function read() {
      const d = x.start.value === 'story' ? script(x.story.value) : null;
      shots(d);
      need('#cast-hint').textContent =
        "You don't have to add pictures. Without one, the studio draws the character.";
      hint.className = 'hint' + (d ? ' good' : '');
      hint.textContent = d
        ? 'Finished script found: ' +
          d.shots +
          (d.shots === 1 ? ' shot' : ' shots') +
          '. It is filmed as written.'
        : x.start.value !== 'story'
          ? 'Write it in any language.'
          : 'Write it in any language, or paste a finished script.';
    }
    x.story.addEventListener('input', () => {
      S.words[x.start.value === 'clip' ? 'clip' : 'film'] = x.story.value;
      err.textContent = '';
      read();
      offerFilm();
    });
    f.addEventListener('change', (e) => {
      err.textContent = '';
      /* What should differ from a video is no story, so each keeps its own. */
      if ((e.target as HTMLInputElement).name === 'start')
        x.story.value =
          S.words[x.start.value === 'clip' ? 'clip' : 'film'] || '';
      read();
      offerFilm();
    });
    x.one.addEventListener('change', () => preview(x.one));
    f.addEventListener('submit', (e) => {
      e.preventDefault();
      const text = x.story.value.trim();
      const go = need<HTMLButtonElement>('#film-go');
      if (x.start.value === 'clip') {
        const file = x.clip.files?.[0];
        err.textContent = wrong();
        if (err.textContent || !file) return;
        go.disabled = true;
        go.textContent = 'Sending';
        return void sendClip(file, {
          kind: 'propose',
          prompt: text.slice(0, 7500) || null,
          options: {
            start: 'clip',
            title: file.name.replace(/\.[^.]*$/, '').slice(0, 80),
            ...(x.reader.value ? { writer: x.reader.value } : {}),
          },
        }).then(
          (j) => {
            S.words.clip = '';
            location.hash = '#item-' + j.id;
          },
          (bad) => {
            err.textContent = why(bad);
            go.disabled = false;
            go.textContent = '';
            offerFilm();
          },
        );
      }
      const one = x.start.value === 'picture';
      const d = one ? null : script(text);
      const own = x.one.files && x.one.files[0];
      const who = one
        ? own
          ? [{ file: own, name: 'picture' }]
          : []
        : [
            ...all('.who.full', box).map((w) => ({
              file: need<HTMLInputElement>('input[type=file]', w).files![0],
              name: need<HTMLInputElement>('input[type=text]', w).value.trim(),
            })),
            ...(d ? all('#shots .full input') : []).map(
              (i) => ({
                file: (i as HTMLInputElement).files![0],
                name: i.getAttribute('data-shot')!,
              }),
            ),
          ];
      const names = who.map((w) => w.name.toLowerCase());
      const o = films();
      const free = x.tier.value === 'free';
      err.textContent = !text
        ? one
          ? 'Say what should move in the picture.'
          : 'Say what happens in the film.'
        : one && !own
          ? 'Add the picture the film starts on.'
          : free && o && !o.gpu
            ? 'Start ComfyUI on the pod, or choose the paid models.'
            : !d && text[0] === '{'
              ? 'This looks like a script, but it cannot be read. Check that all of it was pasted.'
              : !d && text.length > 7500
                ? 'That is too long for an idea. Shorten it to about a page.'
                : names.some((n) => !n)
                  ? 'Give every character a name.'
                  : names.length > 30
                    ? 'At most 30 pictures can be sent with one film.'
                  : new Set(names).size < names.length
                    ? 'Two characters have the same name.'
                    : '';
      if (err.textContent) return;
      go.disabled = true;
      go.textContent = 'Sending';
      const opt: Options = { shape: x.shape.value };
      if (one) opt.start = 'picture';
      if (free) opt.tier = 'free';
      else {
        opt.engine = x.engine.value;
        if (x.model.value) opt.model = x.model.value;
      }
      if (x.writer.value) opt.writer = x.writer.value;
      if (x.until.value) opt.until = x.until.value;
      if (x.moves.value) opt.moves = x.moves.value;
      if (x.review.value) opt.review = x.review.value;
      if (x.detail.value) opt.detail = x.detail.value;
      if (x.finish.value) opt.finish = x.finish.value;
      if (x.seconds.value) opt.seconds = +x.seconds.value;
      if (free && x.fps.value) opt.fps = +x.fps.value;
      if (x.speech.value) opt.speech = x.speech.value;
      if (x.style.value) opt.style = x.style.value;
      if (d && d.title) opt.title = d.title;
      Promise.all(who.map((w) => upload(w.file)))
        .then((paths) =>
          send({
            kind: 'film',
            prompt: d ? null : text,
            options: opt,
            pictures: paths.map((p, i) => ({ name: who[i].name, path: p })),
            ...(d ? { script: text } : {}),
          }),
        )
        .then(
          (j) => {
            S.words.film = '';
            location.hash = '#item-' + j.id;
          },
          (bad) => {
            err.textContent = why(bad);
            go.disabled = false;
            go.textContent = 'Start the film';
          },
        );
    });
    read();
    offerFilm();
  }

  /**
   * Where a film stands, as a short text and a longer explanation. `look`
   * is the colour of the box: `turn` for "your turn", `bad` for trouble.
   */
  function filmState(j: Job): { text: string; more: string; look: string } {
    const p = j.progress;
    const step = (p && p.stage && (STEP[p.stage] || p.stage)) || '';
    if (j.status === 'done') {
      const f = (p && p.film) || {};
      return {
        text: 'Finished',
        more:
          (p && p.note ? p.note + ' ' : '') +
          (          j.options && j.options.until === 'images'
            ? 'You asked for the pictures only. They are in the steps below.'
            : f.key
              ? 'Your film is ready' +
                (f.bytes ? ', ' + size(f.bytes) + '.' : '.')
              : f.wait
                ? 'It is on its way to your film storage. This takes a moment.'
                : (f.why
                    ? 'It could not be put into your film storage: ' +
                      f.why +
                      '. '
                    : '') +
                  'Watch and download it in the studio dashboard, under "' +
                  (p ? p.project : '') +
                  '".'),
        look: f.why ? 'bad' : '',
      };
    }
    if (j.status === 'failed')
      return {
        text: 'Did not work',
        more: j.error || 'The studio could not finish this film.',
        look: 'bad',
      };
    if (j.status === 'queued')
      return {
        text: awake() ? place(j) : 'Getting a machine ready',
        more: awake()
          ? 'It starts as soon as a machine is free for it. Getting another one ready takes up to ten minutes.'
          : waking(j),
        look: '',
      };
    /* Its machine is busy with another film, or gone. */
    if (awake() && j.wish !== 'stop' && j.id in S.line)
      return {
        text: place(j),
        more: 'What you approved is kept. The film goes on as soon as a machine is free for it.',
        look: '',
      };
    if (j.wish)
      return {
        text:
          j.wish === 'stop'
            ? 'Stopping'
            : j.wish === 'change'
              ? 'Your change is on its way'
              : 'Starting again',
        more: awake() ? 'This takes a moment.' : waking(j),
        look: '',
      };
    if (!p || (p.state === 'starting' && awake()))
      return { text: 'Starting', more: 'This takes about a minute.', look: '' };
    if (answered(j))
      return {
        text: 'Answer sent',
        more: awake()
          ? 'The studio reads it within a few seconds.'
          : waking(j),
        look: '',
      };
    if (!awake() && (p.state === 'working' || p.state === 'starting'))
      return {
        text: 'Paused, getting a machine ready',
        more: 'What you approved is kept, and the film goes on by itself. ' + waking(j),
        look: '',
      };
    if (p.state === 'waiting')
      return {
        text: 'Your turn: ' + step,
        more: p.made
          ? 'Look at it above, then answer.'
          : 'The studio has a question.',
        look: 'turn',
      };
    if (p.state === 'broken')
      return {
        text: 'Stopped on an error',
        more:
          'It happened at "' +
          step +
          '". ' +
          (p.note
            ? 'The studio says: ' + p.note.replace(/\.$/, '') + '. '
            : '') +
          'What you approved is kept.',
        look: 'bad',
      };
    if (p.state === 'stopped')
      return {
        text: 'Stopped',
        more:
          (p.note === 'restarted'
            ? 'The pod or the studio was restarted while it worked on "' +
              step +
              '". That step starts again. What you approved is kept.'
            : 'Nothing runs any more, and nothing more is spent. You can leave it like this, or delete it.') +
          ' The film only goes on if you press "Continue the film".',
        look: '',
      };
    if (p.stage === 'who')
      return {
        text: 'Watching your video',
        more: 'The studio looks for everybody in it. This takes about a minute. Then you say who is replaced.',
        look: '',
      };
    return {
      text: 'Working on: ' + step,
      more:
        (p.note ? 'Right now: ' + p.note + '. ' : '') +
        'You can close this page. It goes on by itself.',
      look: '',
    };
  }

  /**
   * Fetches what the steps of a film have made, once for every new version of
   * it. It is a private file, like the pictures.
   */
  function fetchMade(j: Job): Promise<void> {
    const path = j.progress && j.progress.made;
    if (!path || S.made[path]) return Promise.resolve();
    return db.storage
      .from('results')
      .download(path)
      .then((r) => ok(r).text())
      .then((text) => {
        const m: Made = JSON.parse(text);
        const paths = m.pictures.map((x) => x.path);
        ((m.ask && m.ask.files) || []).forEach((f) => {
          if (f.path) paths.push(f.path);
        });
        return sign(paths).then(() => {
          S.made[path] = m;
        });
      });
  }

  /**
   * The steps of a film. One that has made something can be opened to see it;
   * the one being worked on is open from the start.
   */
  function steps(j: Job) {
    const ul = el('ol', 'steps');
    const words = { done: 'Done', now: 'Now', later: '', skipped: '' };
    const p = j.progress;
    const made = p && p.made ? S.made[p.made] : undefined;
    /* The newest step that has something to show opens by itself. */
    const has = (id: string) =>
      !!made && (!!made.words[id] || made.pictures.some((x) => x.stage === id));
    const list = ((p && p.stages) || []).filter(
      (s) => s.is !== 'skipped' || has(s.id),
    );
    const newest = list.filter((s) => has(s.id)).pop();
    list.forEach((s) => {
      const li = el('li', s.is);
      if (s.is === 'now') li.setAttribute('aria-current', 'step');
      const name = el('b', '', STEP[s.id] || s.id);
      const word = el('span', '', s.is === 'skipped' ? 'Yours' : words[s.is]);
      add(ul, li);
      if (!made || !has(s.id)) return add(li, add(el('div'), name, word));
      const d = el('details');
      const key = j.id + s.id;
      d.open = key in S.open ? S.open[key] : s === newest;
      d.addEventListener('toggle', () => {
        S.open[key] = d.open;
      });
      add(li, add(d, add(el('summary'), name, word), result(made, s.id)));
    });
    return ul;
  }

  /** What a button of the studio says, in words for a person. */
  function label(x: Say, q: Ask) {
    const cost = x.usd ? ', about ' + money(x.usd) : '';
    if (x.is === 'pay') return 'Approve and film' + cost;
    if (x.is === 'right') return 'Film only the ones that are right';
    if (x.is === 'rest') return 'Approve this and all the rest';
    if (x.is === 'without') return 'Go on without it';
    if (x.is === 'redo') return 'No, redo this step';
    if (x.is === 'again')
      return (q.stage === 'clips' ? 'Film it again' : 'Try again') + cost;
    return q.says.some((y) => y.is === 'redo') ? 'Yes, do that' : 'Approve';
  }

  /** One thing to look at or listen to, with its name under it. */
  function media(f: Ask['files'][0]) {
    const fig = el('figure', 'look ' + f.kind);
    const url = f.path ? link(f.path) : '';
    if (!url) add(fig, el('div', 'wait', 'This one cannot be shown here.'));
    else if (f.kind === 'image') {
      const i = el('img');
      i.src = url;
      i.alt = f.name;
      const a = el('a');
      a.href = url;
      a.target = '_blank';
      a.rel = 'noopener';
      add(fig, add(a, i));
    } else {
      const v = el(f.kind);
      v.src = url;
      v.controls = true;
      v.preload = 'metadata';
      if (v instanceof HTMLVideoElement) {
        v.loop = true;
        v.playsInline = true;
      }
      add(fig, v);
    }
    return fig;
  }

  /**
   * The open question, with everything needed to answer it: the texts,
   * pictures and videos, a button for each answer, and a box for a change.
   */
  function question(j: Job, q: Ask) {
    if (q.kind === 'who' && q.who) return whoForm(j, q, q.who);
    const box = el('section', 'ask');
    box.setAttribute('data-id', q.id);
    const err = el('p', 'error');
    err.setAttribute('role', 'alert');
    add(
      box,
      el('p', 'turnline', 'Your turn: ' + (STEP[q.stage] || q.stage)),
      el('h2', '', heading(q)),
    );
    if (q.text) add(box, el('p', 'said', q.text));
    const reply = (a: Omit<Answer, 'id'>, b: HTMLButtonElement) => {
      all('button', box).forEach((x) => {
        (x as HTMLButtonElement).disabled = true;
      });
      const was = b.textContent;
      b.textContent = 'Sending';
      err.textContent = '';
      answer(j, { id: q.id, ...a }).then(undefined, (bad) => {
        all('button', box).forEach((x) => {
          (x as HTMLButtonElement).disabled = false;
        });
        b.textContent = was;
        err.textContent = why(bad);
      });
    };

    const grid = el('div', q.picks.some((p) => p.title) ? 'ideas' : 'looks');
    if (q.picks.length)
      q.picks.forEach((p) => {
        const card = el('div', 'pick');
        q.files.filter((f) => f.n === p.n).forEach((f) => add(card, media(f)));
        if (p.title) add(card, el('h3', '', p.title));
        if (p.text) add(card, el('p', '', p.text));
        const one = q.picks.length === 1;
        add(
          card,
          button(one ? 'Use this one' : 'Choose ' + p.n, 'blue', (b) => {
            reply({ send: String(p.n) }, b);
          }),
        );
        add(grid, card);
      });
    else
      q.files.forEach((f) => {
        const m = media(f);
        if (q.files.length > 1) add(m, el('figcaption', '', f.name));
        add(grid, m);
      });
    if (grid.childNodes.length) add(box, grid);

    const row = el('div', 'acts');
    q.says.forEach((x) => {
      const main = x.is === 'approve' || x.is === 'pay';
      add(
        row,
        button(label(x, q), main ? 'blue' : 'line', (b) => {
          reply({ send: x.send }, b);
        }),
      );
    });
    if (row.childNodes.length) add(box, row);
    add(box, changeForm(j, q, reply), err);
    return box;
  }

  /**
   * The question who is replaced by whom. Everybody the studio found in the
   * video is a card; a picture beside it says who takes that place. Nothing is
   * uploaded before the button is pressed.
   */
  function whoForm(j: Job, q: Ask, who: Who) {
    const box = el('section', 'ask');
    box.setAttribute('data-id', q.id);
    const picks = (S.picks[j.id] = S.picks[j.id] || {});
    const err = el('p', 'error', q.text);
    err.setAttribute('role', 'alert');
    const note = el('p', 'hint');
    const go = el('button', 'blue', 'Show me first');
    go.type = 'button';
    const engine = el('select');
    const model = el('select');
    const has = (id: string) => {
      const p = picks[id];
      return !!p && !!(p.file || (id[0] === 'B' && (p.words || '').trim()));
    };
    const time = (n: number) => (+n).toFixed(1).replace(/\.0$/, '');

    /** The parts that change, and what filming them costs with this model. */
    function count() {
      const parts = who.stretches.filter(
        (s) => s.people.some(has) || (!!s.place && has(s.place)),
      );
      who.engines.forEach((e, i) => {
        const o = engine.options[i];
        const long = parts.reduce(
          (n, s) => n + Math.max(e.least || 0, s.to - s.from),
          0,
        );
        o.textContent =
          e.name +
          (e.second && long ? ', about ' + money(e.second * long) : '');
      });
      const full = who.stretches.filter(
        (s) => s.people.filter(has).length > who.most,
      )[0];
      go.disabled = !parts.length || !!full;
      note.textContent = full
        ? 'At most ' +
          who.most +
          ' can be changed at the same time. From ' +
          time(full.from) +
          ' to ' +
          time(full.to) +
          ' seconds there are more.'
        : parts.length
          ? parts.length +
            ' of ' +
            who.stretches.length +
            (who.stretches.length === 1 ? ' part changes.' : ' parts change.') +
            ' First you see one drawn frame of each, which costs a few cents. The video is made after you approve its price.'
          : 'Add a picture to at least one. Whoever has none stays as they are.';
    }

    function card(x: Seen) {
      const place = x.id[0] === 'B';
      const p = (picks[x.id] = picks[x.id] || {});
      const w = el('div', 'swapone');
      const face = el('img');
      face.alt = '';
      if (x.path)
        sign([x.path]).then(() => {
          face.src = link(x.path!);
        });
      const mid = el('div');
      add(
        mid,
        el('b', '', x.who[0].toUpperCase() + x.who.slice(1)),
        el(
          'p',
          'hint',
          'Seen from ' +
            x.seen.map((s) => time(s[0]) + ' to ' + time(s[1])).join(', ') +
            ' seconds',
        ),
      );
      const text = el('input');
      text.type = 'text';
      text.maxLength = place ? 500 : 60;
      text.placeholder = place
        ? 'Or describe it: a palace courtyard at night'
        : 'Name of the new one';
      text.setAttribute('aria-label', text.placeholder);
      text.value = (place ? p.words : p.name) || '';
      const drop = el('label', 'drop');
      const input = el('input');
      input.type = 'file';
      input.accept = 'image/jpeg,image/png,image/webp';
      input.setAttribute('aria-label', 'Picture instead of ' + x.who);
      const img = el('img');
      img.alt = '';
      const away = button('Remove the picture', 'link plainlink', () => {
        if (p.url) URL.revokeObjectURL(p.url);
        delete p.file;
        delete p.url;
        input.value = '';
        paint();
      });
      add(drop, input, el('span', '', 'Add your picture'), img);
      function paint() {
        img.hidden = away.hidden = !p.url;
        if (p.url) img.src = p.url;
        else img.removeAttribute('src');
        drop.classList.toggle('has', !!p.url);
        /* A place is a picture or a description, somebody has a name. */
        text.hidden = place ? !!p.url : !p.url;
        w.classList.toggle('on', has(x.id));
        count();
      }
      input.addEventListener('change', () => {
        const f = input.files?.[0];
        if (!f) return;
        if (p.url) URL.revokeObjectURL(p.url);
        p.file = f;
        p.url = URL.createObjectURL(f);
        const guess = f.name
          .replace(/\.[^.]*$/, '')
          .replace(/[_-]+/g, ' ')
          .trim();
        if (!place && !p.name && /^\p{L}[\p{L}\p{M} ]{1,30}$/u.test(guess))
          text.value = p.name = guess[0].toUpperCase() + guess.slice(1);
        paint();
      });
      text.addEventListener('input', () => {
        if (place) p.words = text.value;
        else p.name = text.value;
        w.classList.toggle('on', has(x.id));
        count();
      });
      add(mid, text, away);
      add(w, face, mid, drop);
      return { w, paint };
    }

    who.engines.forEach((e) => {
      const o = el('option', '', e.name);
      o.value = e.id;
      add(engine, o);
    });
    models().forEach((m) => {
      const o = el('option', '', m.name);
      o.value = m.id;
      add(model, o);
    });
    const list = (title: string, xs: Seen[]) => {
      if (!xs.length) return;
      const g = el('div', 'swapwho');
      add(box, el('h3', '', title), g);
      xs.forEach((x) => {
        const c = card(x);
        add(g, c.w);
        c.paint();
      });
    };
    add(
      box,
      el('p', 'turnline', 'Your turn: ' + STEP.who),
      el('h2', '', 'Who is replaced by whom?'),
    );
    list('In your video', who.people);
    list('Places', who.places);
    const row = el('div', 'pair');
    const one = el('label', 'big');
    const two = el('label', 'big');
    add(one, el('span', 'lbl', 'Filmed by'), engine);
    add(two, el('span', 'lbl', 'Frames drawn by'), model);
    add(row, one, two);
    add(box, row, note, add(el('div', 'acts'), go), err);

    const lock = (on: boolean) =>
      all('button,input,select,textarea', box).forEach((x) => {
        (x as HTMLButtonElement).disabled = on;
      });
    const failed = (e: Error) => {
      lock(false);
      go.textContent = 'Show me first';
      count();
      err.textContent = why(e);
    };
    go.addEventListener('click', () => {
      const on = [...who.people, ...who.places].filter((x) => has(x.id));
      lock(true);
      go.textContent = 'Sending';
      err.textContent = '';
      Promise.all(
        on.map(async (x) => {
          const p = picks[x.id];
          return {
            id: x.id,
            ...(p.name && x.id[0] === 'P' ? { name: p.name.trim() } : {}),
            ...(p.file
              ? { path: await upload(p.file) }
              : { words: (p.words || '').trim() }),
          };
        }),
      )
        .then((sent) =>
          answer(j, {
            id: q.id,
            send: 'picks',
            picks: sent,
            engine: engine.value,
            model: model.value,
          }),
        )
        .then(undefined, failed);
    });
    /* Somebody was missed, or taken for somebody else. */
    add(
      box,
      changeForm(j, q, (a) => {
        lock(true);
        answer(j, { id: q.id, ...a }).then(() => {
          delete S.picks[j.id];
        }, failed);
      }),
    );
    count();
    return box;
  }

  /**
   * The field for a video of one's own: shows it, and knows what is wrong
   * with it before anything is sent.
   */
  function clipField(input: HTMLInputElement, err: HTMLElement) {
    const v = need<HTMLVideoElement>('video', input.parentElement!);
    let long = 0;
    input.addEventListener('change', () => {
      const file = input.files?.[0];
      if (v.src) URL.revokeObjectURL(v.src);
      long = 0;
      err.textContent = '';
      v.hidden = !file;
      input.parentElement!.classList.toggle('has', !!file);
      if (!file) return v.removeAttribute('src');
      /* A moment in, because many videos begin black. */
      v.src = URL.createObjectURL(file) + '#t=0.5';
    });
    v.addEventListener('loadedmetadata', () => {
      long = v.duration || 0;
    });
    /** Why it cannot be sent, or nothing. */
    return () => {
      const file = input.files?.[0];
      return !file
        ? 'Add a video.'
        : file.size > 50e6
          ? 'This video has ' +
            size(file.size) +
            '. At most 50 MB can be sent. Make it shorter, or save it smaller.'
          : long > 60.5
            ? 'This video has ' +
              Math.round(long) +
              ' seconds. At most 60 are possible.'
            : '';
    };
  }

  /** Uploads a video as it is, and puts the job for it in the queue. */
  function sendClip(file: File, job: NewJob): PromiseLike<Job> {
    if (!S.user) return Promise.reject(new Error('You are signed out.'));
    const end = /\.(mov|webm)$/i.exec(file.name);
    const path =
      S.user.id +
      '/' +
      crypto.randomUUID() +
      (end ? end[0].toLowerCase() : '.mp4');
    return db.storage
      .from('uploads')
      .upload(path, file, { contentType: file.type || 'video/mp4' })
      .then((r) => {
        ok(r);
        return db
          .from('jobs')
          .insert({ ...job, source_path: path })
          .select(COLS)
          .single();
      })
      .then((r) => {
        const j: Job = ok(r);
        S.jobs.unshift(j);
        return j;
      });
  }

  /** The page "Swap in a video": the video, a name, and what happens then. */
  function swapView() {
    show('t-swap');
    const f = need<HTMLFormElement>('#swap');
    const input = need<HTMLInputElement>('input[name=clip]', f);
    const title = need<HTMLInputElement>('input[name=title]', f);
    const err = need('#swap-error');
    const go = need<HTMLButtonElement>('#swap-go');
    const wrong = clipField(input, err);
    f.addEventListener('submit', (e) => {
      e.preventDefault();
      const file = input.files?.[0];
      const o = films();
      err.textContent =
        wrong() ||
        /* Nothing said at all: a studio from before the update. */
        (o && o.swap === null
          ? 'The studio has no model for this at the moment.'
          : '');
      if (err.textContent || !file) return;
      go.disabled = true;
      go.textContent = 'Uploading';
      sendClip(file, {
        kind: 'film',
        prompt:
          title.value.trim() || file.name.replace(/\.[^.]*$/, '').slice(0, 80),
        options: { start: 'swap' },
      }).then(
        (j) => {
          location.hash = '#item-' + j.id;
        },
        (bad) => {
          err.textContent = why(bad);
          go.disabled = false;
          go.textContent = 'Find who is in it';
        },
      );
    });
  }

  /** How many seconds a sound has, or 0 when the browser cannot say. */
  function soundLength(file: Blob): Promise<number> {
    return file
      .arrayBuffer()
      .then((b) => {
        const ctx = new AudioContext();
        return ctx.decodeAudioData(b).then(
          (x) => {
            ctx.close();
            return x.duration;
          },
          () => {
            ctx.close();
            return 0;
          },
        );
      })
      .catch(() => 0);
  }

  /** The page "Make a picture talk". */
  function voiceView() {
    show('t-voice');
    const f = need<HTMLFormElement>('#talk');
    const x = f.elements as HTMLFormControlsCollection & {
      source: HTMLInputElement;
      from: RadioNodeList;
      words: HTMLTextAreaElement;
      voice: HTMLSelectElement;
      language: HTMLSelectElement;
      how: HTMLInputElement;
      sound: HTMLInputElement;
      model: HTMLSelectElement;
      may: HTMLInputElement;
    };
    const err = need('#talk-error');
    const go_ = need<HTMLButtonElement>('#talk-go');
    const rec = need<HTMLButtonElement>('#talk-rec');
    const play = need<HTMLAudioElement>('#talk-play');
    const hint = need('#talk-rec-hint');
    /** The recording, and how long it is. */
    let sound: Blob | null = null;
    let long = 0;
    let taping: MediaRecorder | null = null;
    x.words.value = S.words.talk || '';

    const offer = () =>
      (S.studio && S.studio.catalog && S.studio.catalog.talk) || null;
    const own = () => x.from.value === 'sound';
    const text = () => x.words.value.trim();

    /** How long it will be, as far as that is known. */
    const seconds = () => {
      const o = offer();
      if (own()) return long ? Math.max(o ? o.least : 4, long) : 0;
      return text()
        ? Math.max(o ? o.least : 4, text().length / (o ? o.letters : 11))
        : 0;
    };

    /** Shows what fits the choices, and the price of it. */
    const fillIn = () => {
      const o = offer();
      need('#talk-text').hidden = own();
      need('#talk-sound').hidden = !own();
      if (o) {
        choices(
          x.voice,
          Object.entries(o.voices).map(([n, about]) => [n, n + ', ' + about]),
        );
        choices(
          x.language,
          Object.entries(o.languages).sort((p, q) => p[1].localeCompare(q[1])),
          'en',
        );
        choices(
          x.model,
          o.models.map((m) => [
            m.id,
            m.name + ', ' + m.note + ', ' + money(m.usd_second) + ' a second',
          ]),
        );
      }
      const n = seconds();
      const m = o && o.models.filter((y) => y.id === x.model.value)[0];
      need('#talk-price').textContent = !m
        ? ''
        : n
          ? 'About ' +
            Math.round(n) +
            ' seconds, about ' +
            money(n * m.usd_second + 0.02) +
            '.'
          : 'The price depends on how long it is: ' +
            money(m.usd_second) +
            ' a second.';
      const over = !own() && !!o && n > o.most;
      const say = need('#talk-long');
      say.textContent = over
        ? 'That is about ' + Math.round(n) + ' seconds. At most 60 are possible.'
        : 'In any language of the list, in its own letters.';
    };
    S.priced = fillIn;

    /** Takes a recording, and plays it back. */
    const take = (b: Blob | null, secs: number) => {
      if (play.src) URL.revokeObjectURL(play.src);
      sound = b;
      long = secs;
      play.hidden = !b;
      if (b) play.src = URL.createObjectURL(b);
      else play.removeAttribute('src');
      hint.textContent = b
        ? 'This is what it will say, ' + Math.round(secs) + ' seconds.'
        : 'Up to one minute. The video gets exactly this voice.';
      fillIn();
    };

    rec.hidden = !(navigator.mediaDevices && window.MediaRecorder);
    rec.addEventListener('click', () => {
      if (taping) return taping.stop();
      err.textContent = '';
      navigator.mediaDevices.getUserMedia({ audio: true }).then(
        (mic) => {
          const parts: Blob[] = [];
          const began = Date.now();
          const r = new MediaRecorder(mic);
          taping = r;
          take(null, 0);
          rec.classList.add('on');
          const tick = () => {
            const s = Math.round((Date.now() - began) / 1000);
            rec.textContent = 'Stop, ' + s + ' s';
            /* Gone to another page, or a minute is full. */
            if ((s >= 60 || !rec.isConnected) && r.state !== 'inactive')
              r.stop();
          };
          const clock = setInterval(tick, 500);
          tick();
          r.addEventListener('dataavailable', (e) => parts.push(e.data));
          r.addEventListener('stop', () => {
            clearInterval(clock);
            mic.getTracks().forEach((t) => t.stop());
            taping = null;
            rec.classList.remove('on');
            rec.textContent = 'Record again';
            if (rec.isConnected)
              take(
                new Blob(parts, { type: r.mimeType.split(';')[0] }),
                (Date.now() - began) / 1000,
              );
          });
          r.start();
        },
        () => {
          err.textContent =
            'The browser did not allow the microphone. Allow it in the address bar, or choose a file.';
        },
      );
    });
    x.sound.addEventListener('change', () => {
      const file = x.sound.files?.[0];
      x.sound.value = '';
      if (!file) return;
      soundLength(file).then((secs) => {
        const bad = !secs
          ? 'This file cannot be played here. Use an MP3, WAV or M4A.'
          : secs > 60.9
            ? 'This recording has ' +
              Math.round(secs) +
              ' seconds. At most 60 are possible.'
            : file.size > 50e6
              ? 'This file has ' + size(file.size) + '. At most 50 MB can be sent.'
              : '';
        take(bad ? null : file, bad ? 0 : secs);
        err.textContent = bad;
      });
    });
    x.source.addEventListener('change', () => preview(x.source));
    f.addEventListener('input', () => {
      S.words.talk = x.words.value;
      err.textContent = '';
      fillIn();
    });
    f.addEventListener('change', fillIn);

    f.addEventListener('submit', (e) => {
      e.preventDefault();
      const pic = x.source.files?.[0];
      const o = offer();
      const n = seconds();
      err.textContent = !pic
        ? 'Add the picture that should talk.'
        : taping
          ? 'Stop the recording first.'
          : own() && !sound
            ? 'Record something, or choose a file.'
            : !own() && !text()
              ? 'Write what should be said.'
              : n > (o ? o.most : 60) + 1
                ? 'That is about ' +
                  Math.round(n) +
                  ' seconds. At most 60 are possible.'
                : !x.may.checked
                  ? 'Tick the box: you need permission for the picture and the voice.'
                  : S.studio && S.studio.catalog && S.studio.catalog.talk === null
                    ? 'The studio has no model for this at the moment.'
                    : '';
      if (err.textContent || !pic || !S.user) return;
      const mine = own() ? sound : null;
      const who = S.user.id;
      go_.disabled = true;
      go_.textContent = 'Uploading';
      Promise.all([
        upload(pic),
        mine
          ? db.storage
              .from('uploads')
              .upload(
                who + '/' + crypto.randomUUID() + '.audio',
                mine,
                { contentType: mine.type || 'audio/mpeg' },
              )
              .then((r) => ok(r).path as string)
          : null,
      ])
        .then(([source, tape]) =>
          db
            .from('jobs')
            .insert({
              kind: 'talk',
              prompt: mine ? null : text(),
              source_path: source,
              reference_path: tape,
              options: {
                ...(x.model.value ? { model: x.model.value } : {}),
                ...(mine
                  ? { seconds: Math.ceil(long * 10) / 10 }
                  : {
                      voice: x.voice.value,
                      language: x.language.value,
                      ...(x.how.value.trim() ? { how: x.how.value.trim() } : {}),
                    }),
              },
            })
            .select(COLS)
            .single(),
        )
        .then((r) => {
          const j: Job = ok(r);
          S.jobs.unshift(j);
          S.words.talk = '';
          location.hash = '#item-' + j.id;
        })
        .catch((bad: Problem) => {
          err.textContent = why(bad);
          go_.disabled = false;
          go_.textContent = 'Make it talk';
        });
    });
    fillIn();
  }

  /** The studio's own title of a question, in plainer words. */
  function heading(q: Ask) {
    if (q.stage === 'trend' && q.picks.length) return 'Which idea do you like?';
    if (q.says.some((x) => x.is === 'pay'))
      return 'Look before you pay. Is this right?';
    const cast = /^Cast: (.+?) \(/.exec(q.title);
    if (cast)
      return q.picks.length > 1
        ? 'Which ' + cast[1] + ' do you like?'
        : 'Is this your ' + cast[1] + '?';
    const clip = /^Clip ([\w-]+)$/.exec(q.title);
    if (clip) return 'Is shot ' + clip[1] + ' good?';
    if (q.kind === 'review') return 'Is this right?';
    return q.title;
  }

  /** The box to ask for a change, and for several shots, which one. */
  function changeForm(
    j: Job,
    q: Ask,
    reply: (a: Omit<Answer, 'id'>, b: HTMLButtonElement) => void,
  ) {
    const f = el('form', 'changebox');
    const l = el('label');
    const t = el('textarea');
    const b = el('button', 'line', 'Send the change');
    const pick = el('select');
    t.rows = 2;
    t.maxLength = 4000;
    t.placeholder = 'Say it in your own words, in any language';
    /* What is typed stays, also when the page draws itself again. */
    t.value = S.words['ask' + q.id] || '';
    t.addEventListener('input', () => {
      S.words['ask' + q.id] = t.value;
    });
    const who = q.kind === 'who';
    add(
      l,
      el(
        'span',
        'lbl',
        who ? 'Is somebody missing or wrong?' : 'Should something change?',
      ),
      t,
    );
    if (who) t.placeholder = 'The boy in the red shirt at 14 seconds is missing';
    if (q.shots.length > 1) {
      const w = el('label');
      q.shots.forEach((id) => {
        const o = el('option', '', 'Shot ' + id);
        o.value = id;
        add(pick, o);
      });
      add(f, add(w, el('span', 'lbl', 'Which shot?'), pick));
    }
    f.addEventListener('submit', (e) => {
      e.preventDefault();
      if (!t.value.trim()) {
        t.focus();
        return;
      }
      reply(
        {
          send: 'change',
          text: t.value.trim(),
          ...(q.shots.length > 1 ? { shot: pick.value } : {}),
        },
        b,
      );
    });
    return add(
      f,
      l,
      el(
        'p',
        'hint',
        who
          ? 'The studio looks at the video again. That costs a few cents.'
          : 'A change makes this step again and can cost a little.',
      ),
      b,
    );
  }

  /** Puts the answer where the pod reads it, on the film's own row. */
  function answer(j: Job, a: Answer): Promise<void> {
    return Promise.resolve(
      db.from('jobs').update({ answer: a }).eq('id', j.id).select('id'),
    ).then((r) => {
      if (!ok(r).length) throw new Error('This film is not running any more.');
      /* In the list, not in `j`: a refresh may have replaced it meanwhile. */
      S.jobs.forEach((x) => {
        if (x.id === j.id) x.answer = a;
      });
      draw();
      window.scrollTo({ top: 0, behavior: 'smooth' });
      schedule(1500);
    });
  }

  /** What one step made: its pictures, then its texts, the newest first. */
  function result(made: Made, id: string) {
    const box = el('div', 'result');
    const row = el('div', 'faces');
    made.pictures
      .filter((x) => x.stage === id && link(x.path))
      .forEach((x) => {
        const i = el('img');
        i.src = link(x.path);
        i.alt = x.name;
        i.loading = 'lazy';
        add(row, add(el('figure'), i, el('figcaption', '', x.name)));
      });
    if (row.childNodes.length) add(box, row);
    Object.entries(made.words[id] || {})
      .reverse()
      .forEach(([name, text], n) => {
        const pre = el('p', 'made', text);
        if (!n) return add(box, pre);
        const d = el('details', 'older');
        add(box, add(d, el('summary', '', 'Before that: ' + name), pre));
      });
    return box;
  }

  /** What a film has cost, for each kind, and what filming will add. */
  function spending(j: Job) {
    const p = j.progress;
    const names: Record<string, string> = {
      claude: 'Claude, writing and checking',
      image: 'Pictures',
      video: 'Filming',
      audio: 'Voices',
      music: 'Music',
    };
    const rows: [string, string][] = Object.entries((p && p.costs) || {}).map(
      ([k, usd]) => [names[k] || k, money(usd)],
    );
    rows.push(['Spent so far', j.usd ? money(+j.usd) : 'Nothing yet']);
    const box = add(el('div', 'spending'), el('h2', '', 'Cost'), table(rows));
    if (p && p.draw)
      add(
        box,
        el(
          'p',
          'hint',
          'Still to draw: ' +
            p.draw.names.join(', ') +
            '. About ' +
            money(p.draw.usd) +
            ' together.',
        ),
      );
    if (p && p.ahead)
      add(
        box,
        el(
          'p',
          'hint',
          'Filming these ' +
            p.ahead.seconds +
            ' seconds will add about ' +
            money(p.ahead.usd) +
            ', after you approve.',
        ),
      );
    if (p && p.unpriced)
      add(
        box,
        el(
          'p',
          'hint',
          p.unpriced +
            (p.unpriced === 1 ? ' call has' : ' calls have') +
            ' no known price, so the real total is higher.',
        ),
      );
    return box;
  }

  /** A file's size in words: "24 MB". */
  function size(bytes: number) {
    return bytes < 1e6
      ? 'under 1 MB'
      : bytes < 1e9
        ? Math.round(bytes / 1e6) + ' MB'
        : (bytes / 1e9).toFixed(1) + ' GB';
  }

  /**
   * Asks this website's own server for the links to a finished film. They are
   * kept for 50 minutes, a little less than they work.
   * @param anew Ask even if there are links, because they stopped working.
   * @param v An earlier version, counted from 1. 0 is the film as it is now.
   */
  async function filmLinks(j: Job, anew = false, v = 0): Promise<Film> {
    const p = j.progress;
    const at = j.id + '/' + (v || (p?.versions || []).length + 1);
    const old = S.films[at];
    if (old && !anew && Date.now() - old.at < 3000000) return old;
    const { data } = await db.auth.getSession();
    const r = await fetch('/api/film?id=' + j.id + (v ? '&v=' + v : ''), {
      headers: {
        Authorization: 'Bearer ' + (data.session?.access_token || ''),
      },
    });
    const got = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(got.error || 'The film did not load.');
    return (S.films[at] = { ...got, at: Date.now() });
  }

  /** The player of a finished film. Its picture stands there until it plays. */
  function player(j: Job, version = 0) {
    const box = el('div');
    const v = el('video', 'shown film');
    const bad = el('p', 'error');
    bad.setAttribute('role', 'alert');
    v.controls = true;
    v.playsInline = true;
    v.preload = 'metadata';
    v.setAttribute('aria-label', 'Your film');
    if (!version && link(j.thumb_path)) v.poster = link(j.thumb_path);
    let tried = 0;
    let at = 0;
    v.addEventListener('timeupdate', () => {
      if (v.currentTime) at = v.currentTime;
    });
    const load = (anew: boolean) =>
      filmLinks(j, anew, version).then(
        (f) => {
          const on = !v.paused;
          v.src = f.watch;
          if (at) v.currentTime = at;
          if (on) v.play().catch(() => {});
        },
        (e: Error) => {
          bad.textContent = e.message;
        },
      );
    /* A link that ran out in the middle of a film is replaced by a new one,
       at the same second. If that fails too, something else is wrong. */
    v.addEventListener('error', () => {
      if (!v.getAttribute('src')) return;
      if (Date.now() - tried < 60000) {
        bad.textContent =
          'The film did not load. Try again in a minute, or download it.';
        return;
      }
      tried = Date.now();
      load(true);
    });
    load(false);
    return add(box, v, bad);
  }

  /** The film as it was before each change, to watch or to download. */
  function versions(j: Job, left: HTMLElement) {
    const old = (j.progress && j.progress.versions) || [];
    if (!old.length) return null;
    const box = el('section', 'versions');
    add(box, el('h2', 'lbl', 'Earlier versions'));
    old.forEach((f, i) => {
      if (!f.key) return;
      add(
        box,
        add(
          el('div', 'acts'),
          el('b', '', 'Version ' + (i + 1)),
          button('Watch', 'line', () => {
            left.replaceChildren(
              el('p', 'meta', 'Version ' + (i + 1)),
              player(j, i + 1),
            );
            left.scrollIntoView({ behavior: 'smooth' });
          }),
          button('Download', 'line', (b) => {
            b.disabled = true;
            filmLinks(j, false, i + 1)
              .then((l) => {
                location.href = l.download;
              })
              .catch((e: Error) => trouble(e.message))
              .then(() => {
                b.disabled = false;
              });
          }),
        ),
      );
    });
    return box;
  }

  /**
   * The "What should change?" box of a finished film. The studio reads it and
   * makes only the steps again that it touches.
   */
  function remake(j: Job) {
    const f = el('form', 'changebox');
    const l = el('label');
    const t = el('textarea');
    const b = el('button', 'blue', 'Change the film');
    const e = el('p', 'error');
    const id = 'remake' + j.id;
    e.setAttribute('role', 'alert');
    t.rows = 2;
    t.maxLength = 4000;
    t.placeholder = 'The music is too loud. In shot 2 the dog should jump.';
    t.value = S.words[id] || '';
    t.addEventListener('input', () => {
      S.words[id] = t.value;
    });
    f.addEventListener('submit', (ev) => {
      ev.preventDefault();
      if (!t.value.trim()) {
        e.textContent = 'Say what should change.';
        return;
      }
      b.disabled = true;
      e.textContent = '';
      db.rpc('change_film', { job: j.id, said: t.value.trim() }).then((r) => {
        b.disabled = false;
        if (r.error || !r.data) {
          e.textContent = r.error
            ? why(r.error)
            : 'It was not taken. Perhaps your jobs for today are used up, or the studio takes no new work right now.';
          return;
        }
        delete S.words[id];
        t.value = '';
        window.scrollTo({ top: 0, behavior: 'smooth' });
        refresh();
      });
    });
    add(l, el('span', 'lbl', 'What should change?'), t);
    return add(
      f,
      l,
      el(
        'p',
        'hint',
        'Only the steps it touches are made again. New pictures and sound cost a little; before anything is filmed, you see the price and decide. The film as it is now stays as an earlier version.',
      ),
      b,
      e,
    );
  }

  /** The page of one film: its newest picture, its steps and its buttons. */
  function filmView(j: Job) {
    const left = el('div', 'show');
    const side = el('div', 'side');
    const s = filmState(j);
    const p = j.progress;
    const m = p && p.made ? S.made[p.made] : undefined;
    const q = asking(j) && m && m.ask && m.ask.id === p!.ask ? m.ask : null;
    if (p && p.film && p.film.key) add(left, player(j));
    else if (link(j.thumb_path)) {
      const i = el('img', 'shown');
      i.src = link(j.thumb_path);
      i.alt = 'The newest picture of this film';
      add(left, i);
    } else add(left, waiting(j));
    const long = title(j).length > 60;
    add(side, el('h1', '', long ? 'Film' : title(j)));
    if (long) add(side, words(title(j)));
    const box = el('p', 'state ' + s.look);
    box.setAttribute('role', 'status');
    add(side, add(box, el('b', '', s.text), document.createTextNode(s.more)));
    add(side, actions(j), versions(j, left));
    if (j.status === 'done' && p && p.project && !(p.film && p.film.wait))
      add(side, remake(j));
    add(side, steps(j), spending(j));
    add(side, el('p', 'meta', 'Film, ' + day(j.created_at)));
    view.replaceChildren(add(el('div', 'item'), left, side));
    if (q) view.prepend(question(j, q));
    const path = j.progress && j.progress.made;
    if (path && !S.made[path])
      fetchMade(j).then(
        () => {
          if (S.route === 'item-' + j.id) draw();
        },
        () => {
          add(side, el('p', 'error', 'The results of the steps did not load.'));
        },
      );
  }

  /* ---- one piece of work ------------------------------------------------ */
  /**
   * The page of one piece of work: large picture, description, cost, buttons
   * and the change box. Fetches the job first if it is not in the list.
   * @param id The job's id, taken from the address.
   */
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
    if (j.kind === 'film') return filmView(j);
    const job = j;
    const box = el('div', 'item');
    const left = el('div', 'show');
    const side = el('div', 'side');
    if (j.status !== 'done') add(left, waiting(j));
    else if (j.kind === 'propose') add(left, el('p', 'prompt', j.result_text));
    else if (j.kind === 'talk') {
      const v = el('video', 'shown');
      v.controls = true;
      v.playsInline = true;
      v.preload = 'metadata';
      v.poster = link(j.thumb_path);
      v.setAttribute('aria-label', title(j));
      add(left, v);
      if (link(j.result_path)) v.src = link(j.result_path);
      else
        sign([j.result_path]).then(() => {
          if (link(job.result_path)) v.src = link(job.result_path);
        });
    } else {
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
    if (
      j.status === 'done' &&
      j.result_path &&
      !fromClip(j) &&
      j.kind !== 'talk'
    )
      add(side, changeBox(j));
    view.replaceChildren(add(box, left, side));
  }

  /**
   * A description. A long one is folded to five lines with a "Show all"
   * button, so the other buttons stay near the top.
   */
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

  /** The page for an address that leads to nothing. */
  function missing() {
    view.replaceChildren(el('h1', '', 'That is not in your library'));
    const a = el('a', 'link', 'Go to your library');
    a.href = '#library';
    add(view, a);
  }

  /**
   * The "What should change?" box. It sends the finished picture back as the
   * start of a new job, so the old one is kept.
   */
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
  /**
   * Shows the right page: sign-in if nobody is signed in, otherwise the one
   * named in the address after the `#`.
   */
  function draw(): void {
    top_.hidden = !S.user;
    tell();
    const r = S.route;
    if (!S.user) return r.indexOf('join-') === 0 ? joinView(r.slice(5)) : login();
    if (r.indexOf('join-') === 0) return enter(r.slice(5));
    byId('nav-people').hidden = !(S.money && S.money.boss);
    purse();
    all('[data-nav]').forEach((a) => {
      const here =
        a.getAttribute('data-nav') ===
        (r.indexOf('item-') === 0 ? 'library' : r);
      if (here) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    });
    if (r === 'picture') return pictureView();
    if (r === 'video') return videoView();
    if (r === 'swap') return swapView();
    if (r === 'voice') return voiceView();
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
    if (r === 'money' && S.money) return moneyView(S.money);
    if (r === 'people' && S.money && S.money.boss) return peopleView();
    show('t-home');
    fill(need('#latest'), S.jobs.slice(0, 4));
    const turn = S.jobs.filter(asking);
    const a = need<HTMLAnchorElement>('#asks');
    a.hidden = !turn.length;
    a.textContent =
      turn.length === 1
        ? '1 film is waiting for your answer'
        : turn.length + ' films are waiting for your answer';
    if (turn.length === 1) a.href = '#item-' + turn[0].id;
  }

  /**
   * Loads the next 24 older jobs into the library.
   * @param b The "Show older work" button.
   */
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

  /**
   * Runs when the address after the `#` changes, which is what the menu links
   * do. Remembers the new page and shows it.
   */
  function go() {
    const r = location.hash.slice(1) || 'home';
    if (r !== S.route && S.route) window.scrollTo(0, 0);
    S.route = r;
    draw();
    if (S.user) schedule(300);
  }

  /**
   * Puts new facts on the page after a refresh, and only if something changed.
   * It never wipes out what somebody is typing.
   */
  function repaint() {
    tell();
    purse();
    const now = JSON.stringify([
      awake(),
      S.jobs.map((j) => {
        return [j.id, j.status, j.wish, j.answer, j.progress, j.thumb_path];
      }),
      S.line,
      awake() ? '' : S.jobs.filter(busy).map(waking),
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
    if (S.route === 'video') return offerFilm();
    if (S.route === 'swap' || S.route === 'people') return;
    if (S.route === 'voice') return void (S.priced && S.priced());
    if (S.route === 'money' && S.money) {
      /* Only when it changed: a button may be at work. */
      const shown = find('#money-left');
      if (shown && shown.getAttribute('data-is') !== JSON.stringify(S.money))
        moneyView(S.money);
      return;
    }
    if (same) return;
    const t = find<HTMLTextAreaElement>('textarea', view);
    /* Not under somebody's hands: a text half typed, a video playing. */
    const film = S.jobs.filter((x) => 'item-' + x.id === S.route)[0];
    const seen = find('.film', view);
    if (film && film.status === 'done' && film.progress?.film?.key && seen)
      return;
    const open = film && asking(film) && find('.ask', view);
    if (open && open.getAttribute('data-id') === film.progress!.ask) return;
    if (S.route.indexOf('item-') === 0 && t && t.value && !find('.ask', view))
      return;
    const lib = find('#all');
    if (S.route === 'library' && lib) fill(lib, S.jobs);
    else draw();
  }

  /**
   * One round: ask Supabase, show what is new, plan the next round. Every 4
   * seconds while a job is busy, every 8 while a film waits for an answer,
   * otherwise every 25. This is the polling you see as GET.
   */
  function refresh(): Promise<void> {
    if (awake()) S.since = {};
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
        schedule(S.jobs.some(busy) ? 4000 : S.jobs.some(asking) ? 8000 : 25000);
        newer();
      });
  }

  /**
   * Looks every five minutes if the website itself has changed, and offers a
   * reload. An open page never does that by itself.
   */
  function newer() {
    if (Date.now() - S.looked < 300000) return;
    S.looked = Date.now();
    fetch('/version.json', { cache: 'no-store' })
      .then((r) => r.json())
      .then((d: { version: string; site?: string }) => {
        S.site = d.site || '';
        if (!S.version) S.version = d.version;
        if (S.version === d.version || find('#newer')) return;
        const b = button('A new version is ready. Reload', 'newer', () => {
          location.reload();
        });
        b.id = 'newer';
        top_.after(b);
      })
      .catch(() => {});
  }

  /**
   * Plans the next `refresh`. While the tab is hidden it only waits, so
   * nothing is asked for a page nobody looks at.
   * @param ms How long to wait, in milliseconds.
   */
  function schedule(ms: number) {
    clearTimeout(S.timer);
    S.timer = window.setTimeout(() => {
      if (document.hidden) return schedule(2000);
      refresh();
    }, ms);
  }

  /* ---- people and money --------------------------------------------- */
  /** The balance in the menu, for somebody who pays. */
  function purse() {
    const a = byId('nav-money');
    a.hidden = !(S.money && S.money.pays);
    if (S.money && S.money.pays) a.textContent = dollars(S.money.left!) + ' left';
  }

  const WHY: Record<string, string> = {
    welcome: 'Free to start',
    card: 'Paid by card',
    'test card': 'Paid with a test card',
    back: 'Paid back to your card',
    'test back': 'Paid back to the test card',
  };

  /** Asks the website's own server about the card, or has it do something. */
  async function pay(
    what?: object,
  ): Promise<Pay & { go?: string; done?: boolean }> {
    const { data } = await db.auth.getSession();
    const r = await fetch('/api/pay', {
      method: what ? 'POST' : 'GET',
      headers: {
        Authorization: 'Bearer ' + (data.session?.access_token || ''),
        ...(what ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(what ? { body: JSON.stringify(what) } : {}),
    });
    const got = await r.json().catch(() => ({}));
    if (got.error || !r.ok)
      throw new Error(got.error || 'The payment page did not answer.');
    return got;
  }

  /**
   * Goes to a page of Stripe or of a bank. What was typed in the forms would
   * be lost by that, so this tab keeps it until it is back.
   */
  function leave(to: string) {
    try {
      sessionStorage.setItem('words', JSON.stringify([S.user?.id, S.words]));
    } catch {
      /* Not allowed in this browser. Then it has to be typed again. */
    }
    location.href = to;
  }

  /** The words from before `leave`, if the same person is back. */
  function kept(): Record<string, string> {
    try {
      const [who, words] = JSON.parse(sessionStorage.getItem('words') || '[]');
      sessionStorage.removeItem('words');
      return who && who === S.user?.id ? words : {};
    } catch {
      return {};
    }
  }

  /** `Visa ending in 4242` */
  function called(c: { brand: string; last4: string }) {
    return (
      c.brand.charAt(0).toUpperCase() + c.brand.slice(1) + ' ending in ' + c.last4
    );
  }

  /**
   * Charges the card. True when the money is there; otherwise the page goes
   * to the bank, which wants to see its customer first.
   */
  async function charge(usd: number): Promise<boolean> {
    const r = await pay({
      do: 'charge',
      dollars: usd,
      once: crypto.randomUUID(),
    });
    if (r.go) {
      leave(r.go);
      return false;
    }
    await refresh();
    return true;
  }

  /** The card on the page "Your balance": add it, use it, remove it. */
  async function cardBox() {
    const box = need('#card');
    const err = el('p', 'error');
    err.setAttribute('role', 'alert');
    /** Runs one button, and says under it when that goes wrong. */
    const run = (b: HTMLButtonElement, what: () => Promise<unknown>) => {
      const all_ = Array.from(box.querySelectorAll('button'));
      const was = b.textContent;
      all_.forEach((x) => (x.disabled = true));
      b.textContent = 'One moment';
      err.textContent = '';
      what().catch((e: Error) => {
        all_.forEach((x) => (x.disabled = false));
        b.textContent = was;
        err.textContent = e.message;
      });
    };
    try {
      const before = S.pay;
      S.pay = await pay();
      /* A payment may have been found that was not in the balance yet. */
      if (!before) refresh();
    } catch (e) {
      if (!S.pay)
        return box.replaceChildren(el('p', 'hint', (e as Error).message));
    }
    const p = S.pay!;
    if (!box.isConnected) return;
    if (!p.open)
      return box.replaceChildren(
        el(
          'p',
          'hint',
          'Paying by card is not open yet. Ask the person who invited you for more.',
        ),
      );
    const acts = el('div', 'acts');
    const add_ = (text: string, look: string) =>
      button(text, look, (b) => {
        run(b, async () => {
          const r = await pay({ do: 'card' });
          if (r.go) leave(r.go);
        });
      });
    box.replaceChildren();
    if (!p.card)
      add(
        box,
        el(
          'p',
          '',
          'Nothing is charged when you add a card. If you need more than your balance, you see the amount first and decide.',
        ),
        add(acts, add_('Add a card', 'blue')),
      );
    else
      add(
        box,
        el('p', '', called(p.card)),
        add(
          acts,
          ...[p.step, p.step * 2, p.step * 4].map((n) =>
            button('Add $' + n, 'line', (b) => {
              run(b, () =>
                charge(n).then((ok_) => {
                  if (ok_ && S.route === 'money' && S.money)
                    moneyView(S.money);
                }),
              );
            }),
          ),
          add_('Use another card', 'link plainlink'),
          button('Remove the card', 'link plainlink', (b) => {
            run(b, () => pay({ do: 'remove' }).then(() => cardBox()));
          }),
        ),
      );
    if (!p.live)
      add(
        box,
        el(
          'p',
          'hint',
          'Test mode: no real money moves. Use the card number 4242 4242 4242 4242, any later date and any three digits.',
        ),
      );
    add(box, err);
  }

  /**
   * Something was refused because the balance is too small. Offers to charge
   * the card with what is missing, and then presses the same button again.
   */
  async function short(e: Problem) {
    const b = S.pressed;
    let need_ = 0;
    let left = 0;
    try {
      const d = JSON.parse(e.details || '{}');
      need_ = Number(d.need) || 0;
      left = Number(d.left) || 0;
    } catch {
      /* The words alone say enough. */
    }
    try {
      S.pay = await pay();
    } catch {
      return;
    }
    const p = S.pay;
    if (!p.open || find('#short')) return;
    /* Above zero afterwards, or nothing starts. */
    const usd = Math.ceil(Math.max(need_ - left, 0.01 - left) / p.step) * p.step;
    const tpl = need<HTMLTemplateElement>('#t-short');
    document.body.appendChild(tpl.content.cloneNode(true));
    const box = need<HTMLDialogElement>('#short');
    const go_ = need<HTMLButtonElement>('#short-go');
    const err = need('.error', box);
    box.addEventListener('close', () => box.remove());
    need('#short-no').addEventListener('click', () => box.close());
    need('#short-test').hidden = p.live;
    const much = usd > p.most;
    need('#short-text').textContent =
      (e.message || '') +
      (much
        ? ' That is more than can be added at once. Add money on the page "Your balance" first.'
        : p.card
          ? ' What you do not use stays in your balance.'
          : ' Add a card first. Nothing is charged for adding it.');
    go_.textContent =
      much || !p.card
        ? 'Go to your balance'
        : 'Charge $' + usd + ' and go on';
    if (p.card && !much)
      need('#short-text').append(
        ' It is charged to your ' + called(p.card) + '.',
      );
    go_.addEventListener('click', () => {
      if (much || !p.card) {
        box.close();
        location.hash = '#money';
        return;
      }
      go_.disabled = true;
      go_.textContent = 'Charging';
      err.textContent = '';
      charge(usd).then(
        (ok_) => {
          if (!ok_) return;
          box.close();
          if (b && b.isConnected && !b.disabled) b.click();
        },
        (bad: Error) => {
          go_.disabled = false;
          go_.textContent = 'Try again';
          err.textContent = bad.message;
        },
      );
    });
    box.showModal();
  }

  /** The page with one's own balance. */
  function moneyView(m: Money) {
    show('t-money');
    const sum = need('#money-left');
    sum.textContent = m.pays ? dollars(m.left!) : 'You do not pay here';
    sum.setAttribute('data-is', JSON.stringify(m));
    need('#card').hidden = !m.pays;
    need('#card').previousElementSibling!.toggleAttribute('hidden', !m.pays);
    if (m.pays) cardBox();
    const held = need('#money-held');
    held.hidden = !(m.held! > 0);
    held.textContent =
      dollars(m.held || 0) +
      ' more is set aside for work you approved. What is not needed comes back.';
    const list = need('#money-list');
    m.given.forEach((g) => {
      add(
        list,
        add(
          el('li'),
          add(
            el('div', 'who-is'),
            el('b', '', WHY[g.why] || 'Added for you'),
            el('small', '', day(g.at)),
          ),
          el('b', '', dollars(g.usd)),
        ),
      );
    });
    if (!m.given.length) add(list, el('li', '', 'Nothing yet.'));
  }

  /**
   * The address that lets one person in. Always on the public site: the page
   * may be open on a preview, and guests cannot open those.
   */
  function inviteLink(code: string) {
    const at = S.site ? 'https://' + S.site : location.origin;
    return at + location.pathname + '#join-' + code;
  }

  /** The owner's page: who is here, what they have, and letting people in. */
  function peopleView() {
    show('t-people');
    const f = need<HTMLFormElement>('#invite');
    const note = need<HTMLInputElement>('input', f);
    const go_ = need<HTMLButtonElement>('button', f);
    const err = need('.error', f);
    /** Does one thing in the database, and then shows the lists again. */
    const act = (name: string, what: object, b: HTMLButtonElement) => {
      b.disabled = true;
      err.textContent = '';
      return Promise.resolve(db.rpc(name, what))
        .then((r) => {
          if (!ok(r)) throw new Error('The database said no.');
          return fillIn();
        })
        .catch((e: Problem) => {
          err.textContent = why(e);
        })
        .then(() => {
          b.disabled = false;
        });
    };
    const fillIn = () =>
      Promise.resolve(db.rpc('people')).then((r) => {
        const d = ok(r) as People;
        if (S.route !== 'people') return;
        need('#people-rules').textContent =
          'Everybody new starts with ' +
          dollars(d.welcome) +
          ' for free. After that they pay what it costs you, and ' +
          Math.round(d.margin * 100) +
          '% on top.';
        const open = need('#invites');
        open.replaceChildren();
        d.invites.forEach((i) => {
          add(
            open,
            add(
              el('li'),
              add(
                el('div', 'who-is'),
                el('b', '', i.note || 'Invitation'),
                el('small', '', 'Works once, until ' + day(i.until)),
              ),
              button('Copy the link', 'line', (b) => {
                navigator.clipboard.writeText(inviteLink(i.code)).then(
                  () => {
                    b.textContent = 'Copied';
                  },
                  () => {
                    err.textContent = inviteLink(i.code);
                  },
                );
              }),
              button('Cancel it', 'link plainlink', (b) => {
                act('uninvite', { c: i.code }, b);
              }),
            ),
          );
        });
        const list = need('#people');
        list.replaceChildren();
        d.people.forEach((p) => {
          const li = add(
            el('li'),
            add(
              el('div', 'who-is'),
              el('b', '', p.email),
              el(
                'small',
                '',
                (p.active ? '' : 'Shut out. ') +
                  (p.pays
                    ? dollars(p.left) +
                      ' left. Used ' +
                      dollars(p.charged) +
                      ', which cost you ' +
                      dollars(p.cost) +
                      '. Paid ' +
                      dollars(p.paid) +
                      ' by card.'
                    : 'Does not pay. Cost so far ' + dollars(p.cost) + '.') +
                  ' ' +
                  p.jobs +
                  (p.jobs === 1 ? ' piece of work' : ' pieces of work') +
                  (p.last ? ', the last on ' + day(p.last) : '') +
                  '.',
              ),
            ),
          );
          if (p.pays) {
            const n = el('input');
            n.type = 'number';
            n.step = '1';
            n.value = '5';
            n.setAttribute('aria-label', 'Dollars for ' + p.email);
            add(
              li,
              n,
              button('Add dollars', 'line', (b) => {
                act('give', { person: p.id, amount: Number(n.value) }, b);
              }),
            );
          }
          if (p.pays)
            add(
              li,
              button(
                p.tester ? 'Stop test payments' : 'Allow test payments',
                'link plainlink',
                (b) => {
                  act('let_try', { person: p.id, yes: !p.tester }, b);
                },
              ),
            );
          if (!p.boss)
            add(
              li,
              button(p.active ? 'Shut out' : 'Let in again', 'link plainlink', (b) => {
                act('let_in', { person: p.id, yes: !p.active }, b);
              }),
            );
          add(list, li);
        });
      });
    f.addEventListener('submit', (e) => {
      e.preventDefault();
      act('invite', { said: note.value }, go_).then(() => {
        note.value = '';
      });
    });
    fillIn().catch((e: Problem) => {
      err.textContent = why(e);
    });
  }

  /**
   * The page behind an invitation link, for somebody without an account. What
   * happens after it is in `enter`.
   */
  function joinView(code: string) {
    show('t-join');
    const f = need<HTMLFormElement>('#join');
    const x = f.elements as HTMLFormControlsCollection & {
      email: HTMLInputElement;
      password: HTMLInputElement;
    };
    const go_ = need<HTMLButtonElement>('button.blue', f);
    const err = need('.error', f);
    let old = false;
    db.rpc('invite_ok', { c: code }).then((r) => {
      if (r.error || r.data) return;
      go_.disabled = true;
      err.textContent =
        'This invitation was used already, or is too old. Ask for a new one.';
    });
    need('#join-other').addEventListener('click', () => {
      old = !old;
      go_.textContent = old ? 'Sign in' : 'Make my account';
      x.password.autocomplete = old ? 'current-password' : 'new-password';
      need('#join-other').textContent = old
        ? 'I need a new account'
        : 'I have an account already';
    });
    f.addEventListener('submit', (e) => {
      e.preventDefault();
      go_.disabled = true;
      err.textContent = '';
      const who = { email: x.email.value.trim(), password: x.password.value };
      const sent: PromiseLike<{
        error: Problem | null;
        data: { session: unknown };
      }> = old
        ? db.auth.signInWithPassword(who)
        : db.auth.signUp(who);
      sent.then((r) => {
        /* Signed in: onAuthStateChange goes on from here. */
        if (!r.error && r.data.session) return;
        go_.disabled = false;
        const c = r.error && r.error.code;
        err.textContent = !r.error
          ? 'Look in your email and confirm the address. Then open this invitation again.'
          : c === 'user_already_exists' || c === 'email_exists'
            ? 'There is an account with this email. Choose "I have an account already".'
            : c === 'invalid_credentials'
              ? 'That email and password do not match.'
              : c === 'weak_password'
                ? 'Choose a longer password.'
                : c === 'signup_disabled'
                  ? 'New accounts are switched off at the moment. Tell the person who invited you.'
                  : why(r.error);
      });
    });
  }

  /** Signed in and on an invitation link: uses it, and goes to the start. */
  function enter(code: string) {
    db.rpc('join_studio', { c: code }).then((r) => {
      const bad = r.error || !r.data;
      refresh().then(() => {
        location.replace('#home');
        if (bad)
          setTimeout(() => {
            notice.textContent =
              'This invitation was used already, or is too old. Ask for a new one.';
            notice.className = 'notice bad';
            notice.hidden = false;
          }, 50);
      });
    });
  }

  /* ---- signing in ---------------------------------------------------------- */
  /**
   * The sign-in page. On success nothing happens here: `onAuthStateChange`, at
   * the end of this file, notices it.
   */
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
  /* The Sign out button in the menu, on every page. */
  byId('signout').addEventListener('click', () => {
    db.auth.signOut({ scope: 'local' });
  });
  /* Which button was pressed last: after paying, it is pressed again. */
  document.addEventListener(
    'click',
    (e) => {
      const b = (e.target as Element).closest?.('button');
      if (b && !b.closest('#short')) S.pressed = b;
    },
    true,
  );
  window.addEventListener('hashchange', go);

  /* Runs on every sign-in, sign-out and page load. It empties S, so that
     nothing of one account is left for the next, and then shows the page.
     Supabase asks that nothing be awaited inside this callback, so the
     work starts just after it, through setTimeout. */
  db.auth.onAuthStateChange((_, session) => {
    const user = session ? session.user : null;
    if ((user && user.id) === (S.user && S.user.id) && S.route) return;
    clearTimeout(S.timer);
    S.user = user;
    S.jobs = [];
    S.links = {};
    S.words = user ? kept() : {};
    S.films = {};
    S.last = null;
    S.member = S.studio = S.money = S.pay = null;
    S.line = {};
    S.seen = '';
    S.route = location.hash.slice(1) || 'home';
    setTimeout(() => {
      if (!S.user) return draw();
      top_.hidden = false;
      refresh().then(draw);
    }, 0);
  });
})();
