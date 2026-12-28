# PGX pages

A `.pgx` file can describe a live component or a document assembled at build
time. Both use a render block. Components can use state, expressions and
event handlers. Documents can provide the surrounding page and styles.

## A standalone page

Save this as `greeting.pgx` and run `bin/pengu web greeting.pgx --out greeting.html`.

```pgx
document Greeting {
    style {
        body { margin: 2rem; fontFamily: system-ui, sans-serif }
        h1 { color: #006355; letterSpacing: -.04em }
        @media (max-width: 540px) { body { margin: 1rem } }
    }
    render {
        <html lang="en">
            <head><meta charset="utf-8"/><title>Greeting</title>{styles}</head>
            <body><h1>Hello, Pengu!</h1></body>
        </html>
    }
}
```

The compiler writes the document type for an HTML root. Use one root element,
close empty elements with `/>`, and use `disabled={true}` or `hidden={false}`
for boolean attributes. Both `className` and `class` emit the HTML class
attribute. The style parser converts property names to CSS and preserves
custom properties, selectors, quoted values, URLs, media queries and keyframes.

## Mount a component

Put a [component](../demos/web/main.pgx) in `main.pgx`. The optional
[index.pgx](../demos/web/index.pgx) document supplies the mount point and
shared styles. A minimal template looks like this.

```pgx
document App {
    render {<pengu-root/>}
}
```

Run `bin/pengu web main.pgx`. Open `dist/index.html` offline. Each
`pengu-root` owns an independent component instance. The CLI also accepts a
custom HTML template and a plain stylesheet through `--template` and
`--style`. The built page contains the required browser bindings and Wasm.

## Bind data at build time

A document can use named fields such as `<h1 title={tip}>{name}</h1>`.
Use `Document.parse(file, source, [Bind.text("tip", tip), Bind.text("name", name)])`
from [packages/pgx](../language/packages/pgx/index.pg). The result contains
`html`, `css` and the document name. Text bindings are escaped in both
elements and attributes. For a boolean attribute such as
`checked={selected}`, pass `Bind.flag("selected", value)`. A false flag
omits the attribute. Use `Bind.json` for serialized JSON in a data
script, `Bind.script` for trusted script source and `Bind.markup` for
trusted generated markup. Raw bindings are rejected in attributes.
See [the Lab build](../demos/lab/build.pg) and [the site](../demos/site/build.pg).

Run `bin/pengu test tests/pgx.test.pg` to check the parser and renderer.
