# agentic-studio-website

One static page. No build step, no dependencies.

    index.html        the page: markup, styles and one function
    media/            encoded stills; raw footage stays out of git
    vercel.json       security headers and cache policy

## Run it

Open `index.html` in a browser, or serve the folder:

    python3 -m http.server 8000

## Deploy

Vercel, connected to this repo, deploying on push to `main`.
There is nothing to build - it serves the folder as it stands.

## Adding a clip

Encode first; never commit the original.

    ffmpeg -i raw/clip.mov -vf scale=-2:720 -c:v libx264 -crf 26 -an \
           -movflags +faststart media/clip.mp4
    ffmpeg -i media/clip.mp4 -frames:v 1 -y media/clip-poster.jpg

Then add it with `preload="none"`, a `poster`, and no autoplay.
