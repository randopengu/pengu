# Demo site

The [published site](https://randopengu.github.io/pengu/) is a static build.
The Lab and Frostline run locally in the browser. The separate replay
worker and its reference data remain available for regression tests.
The landing page does not start the worker.

The trailer, [four synchronized recordings](https://randopengu.github.io/pengu/four/),
captions, posters and comparison captures are in the
`gh-pages` branch. To reproduce the site from a clean checkout, use
Node 22.16 or later from the repository root.

```sh
git clone --depth 1 --single-branch -b gh-pages https://github.com/randopengu/pengu.git demos/dist/media
bin/pengu make demos --web
bin/pengu make site
```

Serve `demos/dist/site/` on localhost to preview the site. Use HTTPS for a
remote server because the test uses the Web Crypto API to hash state.
To supply your own media directory, use
`bin/pengu make site /path/to/media`. The build reads only `pengu.mp4`, `pengu.en.vtt`,
`portrait.jpg`, `four.mp4`, `four.en.vtt`, `four.jpg` and `compare/index.html`
from that directory.

Run `bin/pengu make test-site` with Chrome and Playwright installed. The
suite serves the generated files on a temporary loopback port. It checks
links, captions, layout, media seeking, both replay hashes and the Lab.
All source pages and styles are [PGX documents](../../docs/PGX.md).
The media archive supplies the prebuilt comparison capture.
