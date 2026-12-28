# Where did that value come from?

`pengu debug --rank` suggests lines to inspect after an out-of-bounds access or integer division or remainder by zero. It runs locally in the native debugger. It never edits the program or changes the result of an instruction.

```sh
bin/pengu debug tests/programs/debug/main.pg --args '[1]' --rank --json
```

This example exits with code 1. Inspect the observed facts first. The index is 2, the array has two elements and the failing instruction reads version 6. In `changes`, version 6 is the write on line 4 of `rules.pg` that increments `cursor` from 1 to 2. Its input is version 5, the initialization on line 3. Rerun with `--args '[0]'` to see the successful result.

## Reading a suggestion

The optional `ranking` object names the model and contains a list of candidates. For each source line the debugger keeps its highest-scoring write. Follow `version` back into the [trace](DEBUG.md#machine-readable-results).

- `hops` counts links from the offending operand to the write. Zero indicates a direct input.
- `matches_operand` records equality with the index or divisor at the fault.
- `score` orders candidates within one report. It has no probability interpretation.

Only retained integer stores linked to the operand are eligible. Parameters can carry a link across a call. A constant divisor, an input supplied directly by the caller, a heap load or a missing history entry can leave the list empty. The 32-entry history also limits how far the debugger can follow a chain. Successful runs omit `ranking`.

## Training

Both the [network](../native/debug/net.pg) and its [trainer](../tools/debug-rank/native/learn.pg) are written in Pengu. Eighteen trace features feed five softsign units and a linear output. Each unit has 18 input weights, one bias and one output weight. The 100 signed 16-bit parameters occupy 200 bytes in [weights.bin](../tools/debug-rank/weights.bin). Divide each little-endian integer by 4096 to recover the weight.

The [generator](../tools/debug-rank/native/programs.pg) produces pairs of programs differing in one expression. The collector runs both through the debugger and requires a passing control and a fault in the changed program. The changed line supplies the training label. The network sees age, frame relationships, value comparisons and dependency flags. It receives no filenames, identifiers, line numbers, program text or mutation labels.

| Split | Pairs | Last integer store | Last linked store | Read and value rule | Network, first suggestion |
| --- | ---: | ---: | ---: | ---: | ---: |
| 10 training families | 180 | 30 | 108 | 108 | 180 |
| 8 separate families | 144 | 36 | 72 | 72 | 80 |

Each cell counts exact line matches. The rule prefers a read by the current statement, then a matching value, then a recent store. The separate families were inspected during development. These measurements cover synthetic examples with many related variants. The model missed every first choice in `mirror`, `bucket` and `pad`. It found all 18 examples each in `page`, `budget`, `sample` and `fraction`, plus 8 in `trim`. Many reports have three or fewer candidates, which makes a top-three result uninformative. Treat the ranking as experimental.

## Reproduce from the SDK root

Use a fresh output directory. The collector launches one pair of programs per variant. Keep the generated reports local, as debugger traces contain source and values.

```sh
bin/pengu make
work=$(mktemp -d)
bin/pengu node tools/debug-rank/collect.pg --root . -- "$work/train" train
bin/pengu node tools/debug-rank/collect.pg --root . -- "$work/test" test
bin/pengu node tools/debug-rank/train.pg --root . -- "$work/train" "$work/wasm.bin"
bin/pengu node tools/debug-rank/measure.pg --root . -- "$work/test" "$work/wasm.bin" test
bin/pengu make ranker
bin/pengu-train "$work/train" > "$work/native.bin"
cmp "$work/wasm.bin" "$work/native.bin"
cmp "$work/native.bin" tools/debug-rank/weights.bin
bin/pengu node tools/debug-rank/verify.pg --root . -- 18
```

The last command checks the order, write versions and numerical scores in the native debugger against the Wasm implementation for all 324 failing runs. It uses the bundled weights. Training a new file leaves the installed debugger unchanged.
