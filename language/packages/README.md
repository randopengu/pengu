# Pengu packages

Use a package import to bring named components into a module.

```pengu
import {ArrayList} from "packages/stdlib";
component Example {
    function main():int {
        let scores=ArrayList<int>();
        scores.add(42);
        return scores.get(0)??0;
    }
}
```

* [Build commands](build) and [tests](test) for [your own project](../../docs/BUILD.md)
* [PGX documents](pgx) and [browser controls](browser) for [web pages](../../docs/PGX.md)
* [Shader compiler](shader) for [typed GPU programs](../../docs/SHADERS.md)
* [Number and string formatting](format) with `NumberFormatter` and `StringFormatter`
* [Standard collections](stdlib) and [their operations](../README.md)
* [Portable data formats, settings, JSON-RPC, ordered collections, search, patches, versions, metrics and linear algebra](portable.md)
* [Networking, streams, clocks, file events, MCP, TOML, regex, compression and ZIP](services.md)
* [P3D](p3d) for [Frostline](../../demos/frostline/README.md)
* [Node](node) for [files, processes and workers](../../docs/APPS.md)
* [SQLite](db/sqlite) and its [host requirements](../../docs/SQLITE.md)
* [Concurrency](concurrent) and [parallel integer operations](../../docs/CONCURRENCY.md)

The host determines which external operations a program can use. In
particular, a standalone browser module has no access to the Node
filesystem or SQLite bindings.
