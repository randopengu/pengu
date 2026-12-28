# SQLite in Pengu

Import [`packages/db/sqlite`](../language/packages/db/sqlite/index.pg). The
[leaderboard](../demos/sqlite/main.pg) runs unchanged on three engines.

```sh
bin/pengu run demos/sqlite/main.pg --jit --sqlite
bin/pengu run demos/sqlite/main.pg --vm --sqlite
bin/pengu node demos/sqlite/main.pg
```

Each invocation prints `O'Neil 🐧 scored 42`. Replace `:memory:` with
`scores.db` to keep the database. On subsequent runs use `CREATE TABLE IF NOT EXISTS`
and choose an update policy for the primary key. Relative paths resolve from
the current working directory on all engines.

```pengu
import {SQLite} from "packages/db/sqlite";

component Players {
    function main():void {
        let db=SQLite.open(":memory:");
        SQLite.exec(db,"CREATE TABLE player(name TEXT PRIMARY KEY)");
        SQLite.transaction(db,()=>{
            SQLite.withStatement(db,"INSERT INTO player VALUES (?)",(s)=>{
                SQLite.bind(s,1,"O'Neil 🐧");
                SQLite.step(s);
            });
        });
        let query=SQLite.prepare(db,"SELECT name FROM player");
        while(SQLite.step(query)){log(SQLite.columnText(query,0));}
        SQLite.finalize(query);
        SQLite.close(db);
    }
}
```

## Operations

- `open(path)` returns a `Database`. Foreign keys are enabled. A `Statement`
  comes from `prepare(db,sql)`. Supply one statement per call. Use
  `exec(db,sql)` for a statement whose results you want to discard.
- Use positional `?` markers for values, starting at **1**. Never splice user
  input into SQL. Unbound placeholders have SQL's default value of NULL.
- `step(s)` returns true with a current row, false on completion and throws
  on failure. Run an INSERT with a single step. Call `reset(s)` before reuse.
  Bindings survive reset. `clearBindings(s)` sets them to NULL.
- The first column is **0**. Read `columns(s)` and `columnName(s,i)` for
  metadata. Use `columnType(s,i)` or `isNull(s,i)` while positioned on a row.
  A mismatched getter throws. Integer narrowing checks the range.
- `finalize(s)` releases a statement. Finalize every statement before
  `close(db)`. The scoped forms `withStatement(db,sql,body)` and
  `withDatabase(path,body)` release their resources when the body returns or throws.
- `transaction(db,body)` commits on success. On a Pengu exception or a commit
  failure it attempts a rollback and rethrows the original exception.
  Use `begin(db)`, `commit(db)` and `rollback(db)` for explicit control.
  A second BEGIN on the same connection is an error. Use SQL savepoints
  for nested units of work.

| SQL storage class | Pengu | Bind | Read |
|---|---|---|---|
| integer | int | bindInt | columnInt |
| integer | long | bindLong | columnLong |
| real | decimal | bindReal | columnReal |
| text | string | bind | columnText |
| blob | int[] of bytes, 0–255 | bindBlob | columnBlob |
| null | — | bindNull | isNull |

Pengu strings can contain U+0000. Both SQLite adapters reject embedded
zeros in text arguments because the Node text interface can truncate such
values. Use a BLOB for binary content or text containing a zero byte. Select
`CAST(value AS BLOB)` to read those bytes from an existing text column.

## Runtime and verification

The native runner links system SQLite through the [Pengu binding](../native/sqlite/api.pg).
Linux builds need the SQLite development files (e.g. `libsqlite3-dev`).
Pass `--sqlite` only for trusted programs. This grants file access through
SQLite, including SQL such as ATTACH. Checking, compiling and loading a
plain browser module do not install this device. The SDK's local Node
runner already grants filesystem and process access. It loads the built-in
[`node:sqlite`](https://nodejs.org/download/release/v22.23.3/docs/api/sqlite.html)
only on the first open. Use Node 22.16+ on the 22.x line, or a newer
release with `StatementSync.setReturnArrays`. Node 22 may print an experimental
API warning. No npm database driver or per-program JavaScript is required.

```sh
bin/pengu build demos/sqlite/main.pg --target node -o leaderboard.wasm
bin/pengu node leaderboard.wasm
bin/pengu make test-sqlite
```

The test suite rotates writers and readers between VM, LLVM and Node. It
checks the on-disk SQLite header, `PRAGMA integrity_check`, transaction
rollback, stale handles, signed 64-bit limits, blobs, NULL and Unicode.
See [SQLite statement lifecycle](https://www.sqlite.org/c3ref/stmt.html).
