# Qwen Chat

Run a local text model with the same self-hosted compiler that builds Frostline. The code accepts a model path and never calls an inference server. You provide the weights.

## Native CPU

After building the Pengu tools on Linux x86-64 or Apple Silicon, run the following from the project root.

```sh
bin/pengu make qwen-chat
bin/pengu demo qwen-chat --native /path/to/Qwen3.5-4B-Q8_0.gguf "Name three moons of Jupiter." --stats
bin/pengu demo qwen-chat --native /path/to/Qwen3.5-4B-Q8_0.gguf --workers 10
```

The chat is a separate build. Running `bin/pengu make demos` also builds it. The build uses the self-hosted compiler to emit two binary [PGI images](../../docs/IMAGES.md) and embeds them with the native runtime. The resulting `demos/qwen-chat/dist/qwen-chat` works directly with the model file and the system LLVM library. It runs without Python, Node, a WASM runtime, a model server or llama.cpp. LLVM compiles the two entry points for the host CPU at startup. This is a native JIT. Start it once and keep the prompt open for follow-up questions.

[Terminal](terminal.pg) handles the dialogue, token stream and stop conditions. [Jobs](jobs.pg) splits long reads into bounded windows and calls the same [Rows](rows.pg) as the Node version. The [Pengu host](native/main.pg) owns the terminal, clock, memory for a read-only snapshot of the file, elementary math and threads. Each thread has its own bounded arena. One compiled worker entry point serves all threads. The main program and worker have separate device tables. The native host accepts files up to 6 GiB and retains the entire file in RAM. Allow additional space for caches and working buffers.

## Node CPU

Use Node.js 22 with WebAssembly SIMD. Start at the repository root. The included compiler image is enough for this example.

```sh
bin/pengu demo qwen-chat --node /path/to/Qwen3.5-4B-Q8_0.gguf "Name three moons of Jupiter."
bin/pengu demo qwen-chat --node /path/to/Qwen3.5-4B-Q8_0.gguf --workers 8
```

The second command opens a terminal chat. Type `/reset` to clear the conversation or `/exit` to quit. On Windows use `pengu.cmd demo qwen-chat --node`. The optional `bin/pengu make qwen-wasm` target writes standalone model, row and job modules for inspection.

The tested public file is [Qwen3.5-4B-Q8_0.gguf from Unsloth](https://huggingface.co/unsloth/Qwen3.5-4B-GGUF/blob/main/Qwen3.5-4B-Q8_0.gguf). Its SHA-256 is `10cc391b403021dd11c614679d2fd92f611c3681d29e29651b717316965d61e1`. See the [model card](https://huggingface.co/Qwen/Qwen3.5-4B) for the original model. Download only from a source you trust, verify your file and keep it unchanged during inference. The repository contains no weights.

| Option | Effect |
| --- | --- |
| `--workers N` | Assign fixed CPU worker ranges. The default uses half the available parallelism, up to 16. |
| `-n N` | Generate up to N tokens. The default is 64. |
| `--context N` | Reserve up to 1,024 positions, including the prompt. |
| `--stats` | Print timings on stderr. The native runner also reports JIT work, file reads and heap usage. |
| `--json` | Print token IDs, decoded text, timing, position and the termination flag. |
| `--raw` | Complete a plain text prefix with the byte-pair encoder. |
| `--console` | Use the original single-turn console template. |

The default chat opens an empty thinking block. The two single-turn profiles reset on each prompt. Pass a question as a single quoted argument or pipe UTF-8 input to the program.

## What runs where

* [Engine](main.pg) and [Forward](forward.pg) own the prompt, session state, prefill, model execution and greedy selection. [Prompt](prompt.pg) uses the original byte-pair merging order.
* [Aion](aion.pg) reads flat AION v4 Q8 profiles for 0.8B and 2B. [Gguf](gguf.pg) and [Metadata](metadata.pg) read the tested Qwen3.5 4B GGUF v3 layout directly. The model file can be larger than a WebAssembly memory. Workers read disjoint row ranges through a bounded window.
* [Delta](delta.pg) runs the convolution and computes the gates. [Recurrence](recurrence.pg) keeps each worker's recurrent matrix across tokens. [Attention](attention.pg) handles rotary embeddings and grouped-query attention. [Project](project.pg) computes the feed-forward layers and the tied vocabulary projection.
* [Rows](rows.pg) decodes Q8 blocks and applies their scales. The compiler lowers a checked 32-element dot product to [LLVM vectors](../../native/jit/vector.pg) or [WebAssembly SIMD](../../compiler/wasm/simd.pg). The first array holds signed bytes. The second holds binary32 bit patterns. The first offset counts bytes and the second counts elements.
* [Chat](chat.pg), [Session](session.pg) and [Generate](generate.pg) run the Node command line, select the prompt and stream tokens. The native and Node commands share their [options](native/arguments.pg) and [job kernel](jobs.pg). The SDK provides [Wasm instances](../../language/packages/node/instance.pg), [file windows](../../platform/node/ranges.mjs) and [worker threads](../../platform/node/file-workers.mjs).

This demonstration covers CPU text inference. It does not implement sampling, image input, training or GPU execution. The GGUF reader checks dimensions, tensor spans and vocabulary structure. It expects Q8_0 projections and F32 norms and convolution weights. AION uses the original approximate math and rotary order. GGUF uses the Qwen3.5 layout and scalar math services.

## Reproduce

```sh
bin/pengu make test-chat
bin/pengu make test-chat /path/to/Qwen3.5-4B-Q8_0.gguf
bin/pengu node demos/qwen-chat/tests/reference.pg --root . -- \
  /path/to/qwen3.5-0.8b.bin /path/to/sse2-logits.f32
```

The first command tests the native host, argument parser, SIMD, quantized rows and malformed inputs without weights. Supplying a model also exercises tokenization, multi-turn dialogue, nine forward passes and a reset. Pass a second file to the reference program to check every binary32 value against it.

For the native comparison, use a fresh output path. This developer mode takes a JSON array of token IDs. It stores a raw little-endian binary32 vector for each position.

```sh
bin/pengu demo qwen-chat --native /path/to/qwen3.5-0.8b.bin --workers 18 \
  --ids '[248045,846,198,14556,248046,198,248045,74455,198]' --dump-logits ./pengu.f32
cmp ./pengu.f32 /path/to/sse2-logits.f32
```

With the 0.8B SSE2 reference file the test compares nine complete vectors. It checks 2,234,880 binary32 values and runs the first position again after reset. Neither the private model nor its reference file is required for the other tests. For the captured measurements, see the [verification notes](../evidence/README.md).
