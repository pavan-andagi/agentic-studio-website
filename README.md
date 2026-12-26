# agentic-studio-website

Two static pages. One of them is written in TypeScript, so there is a
small build: `npm run build` puts the finished site in `dist/`. Vercel does
that on every push. If TypeScript finds a mistake the build stops, and the
live site stays as it was.

    index.html        the front page, open to everybody
    studio.html       the studio, signed in: make pictures, library
    src/studio.ts     ... what it does; the build makes studio.js from it
    studio.css        ... how it looks
    supabase.js       Supabase's own library, version 2.121.0, unchanged
    media/            encoded stills; raw footage stays out of git
    vercel.json       security headers and cache policy

## Run it

Open `index.html` in a browser, or serve the folder:

    python3 -m http.server 8000

## Deploy

Vercel, connected to this repo. A push to `development_branch` gives a
preview; a merge into `main` goes live.

## Adding a clip

Encode first; never commit the original.

    ffmpeg -i raw/clip.mov -vf scale=-2:720 -c:v libx264 -crf 26 -an \
           -movflags +faststart media/clip.mp4
    ffmpeg -i media/clip.mp4 -frames:v 1 -y media/clip-poster.jpg

Then add it with `preload="none"`, a `poster`, and no autoplay.

## The studio page

It talks to Supabase only. The pod comes looking for work by itself.
The database is set up by `setup/website.sql` in the studio's repo. Only
the publishable key belongs here; the secret one stays on the pod.
