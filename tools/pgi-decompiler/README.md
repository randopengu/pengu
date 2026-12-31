# PGI v5 Decompiler

Self-hosted Pengu tool that decodes binary PGI v5 images (`.pgi`) into `.pg` source or disassembly.

## Files

- `model.pg` — decoded image representation and opcode tables
- `decode.pg` — PGI v5 binary decoder
- `format.pg` — literal, type, and identifier formatting
- `disasm.pg` — bytecode disassembler
- `emit.pg` — `.pg` emitter (with structured `while`/`if`/`else` recovery and `__pc` fallback)
- `main.pg` — `PgiDecompile` entrypoint (`decompile`, `disasm`, `decompileToFile`, `disasmToFile`)

## Build

```sh
./bin/pengu build tools/pgi-decompiler/main.pg -o tools/pgi-decompiler/pgi_decompile.pgi
```

Built `tools/pgi-decompiler/*.pgi` files are ignored by git.

## Run

```sh
./bin/pengu-native tools/pgi-decompiler/pgi_decompile.pgi PgiDecompile.decompile --vm --files --args '["path/to/program.pgi"]'
./bin/pengu-native tools/pgi-decompiler/pgi_decompile.pgi PgiDecompile.disasm --vm --files --args '["path/to/program.pgi"]'
./bin/pengu-native tools/pgi-decompiler/pgi_decompile.pgi PgiDecompile.decompileToFile --vm --files --args '["in.pgi","out.pg"]'
./bin/pengu-native tools/pgi-decompiler/pgi_decompile.pgi PgiDecompile.disasmToFile --vm --files --args '["in.pgi","out.disasm"]'
```

For large images, pass `--arena-mib 64 --fuel 500000000`.
