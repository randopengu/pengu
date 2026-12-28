# Named data in Pengu

A layout gives names and fixed sizes to the contents of an integer buffer.
The Pengu compiler checks the same declarations on the VM, LLVM,
browser and Node targets. See [the complete example](../tests/programs/layouts/arena.pg)
and [the schema](../tests/programs/layouts/arena.pgl).

    layout Player { health, armor:int; }
    layout Team { members:Player[3]; }
    layout Arena { player:Player; teams:Team[2]; }
    layout SessionData extends Arena { round:int; }

Import the schema from each file that uses its types. The child keeps the
entire parent prefix. A session can pass its game to a function expecting
Arena without packing or copying it.

    import layout "./arena.pgl";
    component ArenaDemo {
        state { game:SessionData; }

        function start():void {
            this.game=SessionData.create();
            this.game.player.health=40;
            this.game.teams[1].members[2].armor=2;
        }
    }

Run the checked-in example from the root.

    bin/pengu run tests/programs/layouts/arena.pg score --args '[1,2]' --vm
    bin/pengu run tests/programs/layouts/arena.pg score --args '[1,2]' --jit
    bin/pengu build tests/programs/layouts/arena.pg --target node -o arena.wasm
    bin/pengu node tests/layouts.pg --root .

Both runs return 42. A team index of 2 or a member index of 3 fails even
when the underlying storage has more room.

## Rules

* Declare nested types before their users. Scalar fields are signed integers.
  Fixed arrays are nonempty. An underscore reserves unnamed storage.
* A state field starts empty. Call `T.create()` before accessing its fields.
  This allocates `T.words` zeroes once. Reuse the record on subsequent ticks.
* Select fields by name. Arrays use zero-based subscripts and `.length`.
  The compiler checks literal indices. Dynamic indices are checked at runtime.
  Direct numeric indexing of a layout variable and unknown fields are errors.
* Existing binary formats can use the fixed array properties `.start` and
  `.stride`, plus `.offset(index)` and `.index(offset)` for cursor arithmetic.
  These conversions allow the end cursor. Subscript bounds apply when reading
  or writing an element. `value.clear(n)` clears a prefix of n words.
* Each record occupies at most 1,048,576 words. The active runtime can impose
  smaller memory limits.

## Implementation boundary

[Layouts](../compiler/layouts.pg) and [LayoutFiles](../compiler/layoutfiles.pg)
resolve named types inside the compiler. [Packed](../compiler/packed.pg) checks
field paths and emits ordinary array operations with checked indices.
No temporary source tree is needed. The [Pengu inspection adapter](../frontend/layout/schema.pg) calls
[Compiler.schema](../compiler/schema.pg) to request the same field table.
After lowering, parameters have the integer array ABI. External callers must
supply a record of the correct type and size.

The public Frostline inspection command uses the [same schema](../demos/frostline/src/frame.pgl)
to decode the portable prefix. Only the diagnostic raw format exposes offsets.
Window dimensions, input, uniforms and GPU resources stay outside that prefix.

For a standalone program that provides `slots` and `frame`, the native
streamer accepts `--inspect MODULE.pgi SCHEMA` after `--vm` or `--jit`.
The [host](../native/app/inspection.pg) checks both public signatures.
`Inspect.configure(schema:int[]):int` returns the expected record size in
words. `Inspect.json(raw:int[], view:Frame, output:int[]):int` receives two
views of one copy of the frame. It writes a single line of UTF-8 bytes to
the output array and returns the byte count. The host appends the newline.
The inspector starts each frame with the state saved after configuration.
