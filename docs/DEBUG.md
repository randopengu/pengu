# Debugging Pengu programs

Run `pengu debug` from an SDK with the native runner installed. The command compiles a source graph, checks the generated image and executes one entry in the VM. It uses the same instruction handlers as `pengu run --vm`. It needs no network service.

## Inspect a failure

From the SDK root, try these examples. Each command intentionally exits with status 1.

```sh
bin/pengu debug tests/programs/debug/main.pg --args '[1]'
bin/pengu debug tests/programs/debug/main.pg divide --args '[0]'
bin/pengu debug tests/programs/debug/main.pg spin --args '[20000]' --fuel 1000
```

The first run reports the failing source statement and the runtime array bounds.

```text
array index out of bounds at rules.pg:5  Rules.lookup  (pc 8, frame 2)
  > return xs[cursor];
  index 2, length 2, valid range 0..1 inclusive
```

Look at the stack to see where `Demo.main` called `Rules.lookup`. The recent writes show that line 4 changed `cursor` from 1 to 2. Use `--args '[0]'` to observe a successful run returning 42.

The second example shows the actual operands `81 / 0`. In the third, the debugger counts executions of each mapped statement and identifies the most visited one. A high count alone does not prove that a loop is infinite.

Add [`--rank`](RANKING.md) for an experimental, local list of writes that contributed to the bad index or divisor. The list uses the same recorded execution. It can be empty.

## Step through the call

```sh
bin/pengu debug tests/programs/debug/main.pg --args '[0]' --interactive
```

Enter the commands below at the `(pengu)` prompt. Alternatively, save them in a text file and replace `--interactive` with `--commands commands.txt`.

```text
break rules.pg:3
continue
watch cursor
next
print cursor
next
stack
frame 1
print xs
finish
locals
continue
```

The first watchpoint shows the initial value of `cursor`. The second shows the increment. After `finish` the caller has assigned 42 to `answer`. The VM executes each instruction once. The debugger never replays a call to recover its arguments.

| Command | Action |
| --- | --- |
| `step` or `s` | Stop at the next mapped statement, including inside calls. |
| `next` or `n` | Stop at the next statement at the same or a shallower depth. |
| `finish` or `f` | Run to a statement in a caller, or to program exit. |
| `continue` or `c` | Run until a breakpoint, watchpoint, failure or exit. |
| `break [FILE:]LINE` | Set a breakpoint on all executable statements at this location. Use a module path shown by the debugger, relative to the source root. A bare line uses the selected frame's file. |
| `clear [FILE:]LINE` | Remove breakpoints at that location. |
| `stack` or `bt` | Show the current call stack with the innermost frame numbered #0. |
| `frame N` | Inspect stack entry #N. Execution commands still advance the innermost frame. |
| `locals` | Show initialized named slots in the selected invocation. A slot can outlive its lexical scope. |
| `print NAME` or `p NAME` | Read a local variable. Use `$2`, for example, to disambiguate shadowed names by slot. |
| `watch NAME` | Watch a single slot in the selected invocation. Stop immediately after initialization or a change of its stored bits. In-place changes to array elements keep the same handle. |
| `unwatch` | Remove the current watch. |
| `history` | Show up to 32 recent parameter bindings and writes to named locals across calls. |
| `help` | List commands. |
| `quit` or `q` | End a live session or leave the postmortem prompt. |

Breakpoints and watchpoints can interrupt `next` and `finish`. On a runtime failure, the prompt stays open for inspection. Execution cannot resume after a fault. End of input continues a live run without further stops or closes the postmortem prompt.

## Machine-readable results

```sh
bin/pengu debug tests/programs/debug/main.pg --args '[1]' --json
```

The command writes one JSON object to stdout with schema `pengu-debug-v1`. A completed run exits 0. A VM fault exits 1 and still produces the report. Setup failures such as invalid source, arguments or command-line options use ordinary CLI diagnostics. The text modes keep diagnostics on stderr and successful guest output on stdout.

| Field | Meaning |
| --- | --- |
| `tier`, `steps`, `status`, `stdout` | VM tier, instruction count, numeric runtime status and guest output. Some operations spend extra fuel, so the instruction count can be below the fuel limit. |
| `error`, `site`, `facts` | Present on failure. The site identifies the module, method, one-based source line, source text, zero-based instruction offset and invocation ID. |
| `frames` | Innermost frame first. Each frame has a distinct invocation ID in `frame` and a list of initialized locals with `name`, `slot`, `type` and display `value`. A successful run shows the entry frame at return. |
| `changes`, `omitted_changes` | Last 32 named slot writes in chronological order and the count of earlier writes. Each entry carries its location, `frame`, `slot`, `name`, `type`, `step`, `op` (parameter or store), `before`, `after` and a one-based `version` unique within the run. An empty `before` means the slot was uninitialized. |
| `changes[].read` | True when this version is still current and the active statement in that frame read it. This includes suspended callers. |
| `changes[].inputs`, `omitted_inputs` | Up to 32 distinct versions of named slots read in that frame since the statement started, before this write. A version can precede the retained history. This list is empty on parameter entries. |
| `changes[].value_inputs` | Versions that supplied this stored value, including tracked scalar operations, direct call arguments and returns. |
| `facts.operand_inputs` | Versions that supplied the failing index or divisor. The dividend and unrelated statement reads are excluded. |
| `ranking` | Optional experimental suggestions on failed runs with `--rank`. See [training and limitations](RANKING.md). |

For example, the write to `cursor` on line 4 lists the initialization on line 3 in both `inputs` and `value_inputs`. A statement can evaluate multiple expressions. Use the latter field to follow a particular value. The debugger tracks at most 32 versions per value and sets `truncated_inputs` when that limit is exceeded. Heap mutations, aliases, host results and indirect calls can break the chain.

For failed array accesses, `facts` contains `index` and `length`. Insertions also report `max_insert_index`. Integer division and remainder report `operator`, `left` and `right`. Fuel exhaustion reports the most visited statement's `file`, `method`, `line` and `visits` when available. Other faults may have empty facts.

Display values and arithmetic operands are strings to preserve 64-bit integers. A historical reference such as `int[]@0` identifies a guest handle. Current scalar arrays preview up to eight values and strings preview up to 128 UTF-16 units. A report can include sensitive source, arguments, variables and output. Review it before sharing.

## Scope

```text
pengu debug FILE.pg [FUNCTION] [--args JSON] [--fuel N] [--arena-mib N]
    [--root DIR] [--ownership] [--rank] [--sqlite] [--files] [--interactive | --commands FILE | --json]
```

The default entry is `main`. Source maps and slot names are generated alongside the executable and loaded after image verification. Source excerpts come from the same input graph used to compile this run. No installed image format changes are needed. Multiple statements can share a line, and compiler-generated instructions can inherit the preceding location.

Tracing starts at the chosen entry after component initialization. It follows the coordinator VM. Cached derived results can skip function bodies and parallel workers have their own execution state. The debugger cannot step into worker threads, JIT code, host operations or startup hooks. It does not execute user expressions at the prompt.
