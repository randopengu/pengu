# Building and testing a project

The SDK commands run on Node.js 22.16 or newer. Put the SDK's `bin`
directory on your path. On Windows use `pengu.cmd` from the SDK root.
Start with an empty project directory. No dependencies or manifest are
needed for this example.

The native runner also needs Clang, a shared LLVM library, SQLite and zlib.
See the [native build requirements](../README.md#native-tools) and
[device options](devices.md) for file access and standard I/O.

## A small project

Save this program as `answer.pg`.

```pengu
component Answer {
    function twice(n:int):int {return n*2;}
    function main():int {return this.twice(21);}
}
export {Answer}
```

Save the tests as `answer.test.pg`.

```pengu
import {Assert,TestRunner} from "packages/test";
import {Answer} from "./answer.pg";

component AnswerTests {
    function main():void {
        let suite=TestRunner.suite("Answer");
        TestRunner.test(suite,"positive",()=>{Assert.equal(Answer.main(),42);});
        TestRunner.test(suite,"negative",()=>{Assert.equal(Answer.twice(-3),-6);});
        TestRunner.finish(suite);
    }
}
export {AnswerTests}
```

Run `pengu test`. It finds files ending in `.test.pg` and runs each in a
separate Node process. Discovery skips hidden entries, symlinks, `dist`,
`target` and `node_modules`. You can pass directories or individual files,
including a plain `.pg` program. The runner returns a nonzero exit code
if a suite fails or no files match. Within a suite, `TestRunner.test`
records thrown errors and continues. `finish` reports all failures.

Put this recipe in `build.pg`.

```pengu
import {Build,Plan} from "packages/build";
import {Process} from "packages/node";

component MyBuild {
    function main():void {
        let targets=Plan.create();
        Plan.add(targets,"test",[]);
        Plan.add(targets,"dist",["test"]);
        let goals=Process.args();
        if(goals.length==0){goals.push("dist");}

        for(target of Plan.order(targets,goals)){
            if(target=="test"){Build.pengu(["test"]);}
            if(target=="dist"){
                let dir=Build.stage("dist");
                Build.pengu(["wasm","answer.pg",dir+"/answer.wasm"]);
                Build.publish(dir+"/answer.wasm","dist/answer.wasm");
            }
        }
    }
}
export {MyBuild}
```

```sh
pengu make dist
pengu node dist/answer.wasm
```

The first command runs both tests before compiling. The second prints
`42`. Try `pengu make test` to run only the prerequisite, or change an
expected value to see the build stop before publishing a new module.

## The build API

[Plan](../language/packages/build/plan.pg) checks the whole dependency
graph for the requested targets before any command runs. It reports
cycles with their path and orders shared dependencies once.

[Build](../language/packages/build/commands.pg) passes arguments as a
vector. A filename containing spaces stays one argument. `Build.pengu`
calls this SDK. `Build.task` runs a project-local Pengu file. Use
`Build.run` for an external tool and `Build.read` to capture its output.
`Build.stage` creates a temporary directory next to the output. On success,
`Build.publish` checks the file and renames it into place. The host cleans
up staging directories on exit.

The [test package](../language/packages/test) includes equality, approximate
numeric comparisons, arrays and exception checks. Optional helpers drive
[WebAssembly](../language/packages/test/wasm.pg) and
[Chrome](../language/packages/test/browser.pg) from Pengu. The browser
helper needs Playwright installed under the SDK's `language/` directory.

## Building the SDK itself

Run these commands from the SDK root after installing the [prerequisites](../README.md#native-tools).

| Command | Purpose |
| --- | --- |
| `bin/pengu self-test` | Rebuild the bundled compiler on Node and check an example |
| `bin/pengu make inventory` | Count physical lines, files and bytes by source language |
| `bin/pengu make` | Build the native hosts and verify the compiler bootstrap |
| `bin/pengu test tests` | Run the package and command tests |
| `bin/pengu make test` | Check the compiler, VM, LLVM, Wasm and host services |
| `bin/pengu make demos --web` | Build the offline pages with Node |
| `bin/pengu make demos` | Also build the desktop game and native chat |
| `bin/pengu make test --demos` | Include desktop, browser and demo checks |
| `bin/pengu make devtools` | Build the [Chrome extension](DEVTOOLS.md) |
| `bin/pengu make ranker` | Build the native [debugger training tool](RANKING.md) |
| `bin/pengu make profile-frostline bridgeFight out` | [Profile a replay frame](PROFILING.md#profile-a-frostline-frame) on VM and LLVM |
| `bin/pengu make test-chat MODEL` | Test the local Qwen model, including a reset |
| `bin/pengu make test-site MEDIA_DIR` | Build and exercise the static site with local recordings |

The [SDK recipe](../build.pg) loads [demo recipes](../demos/build.pg) only
for targets that need them. You can distribute the language separately
by leaving out the `demos/` directory. The command line, builds and tests
execute trusted local code.

A full SDK build also compiles [the command dispatcher](../platform/node/cli.pg)
to `bin/pengu-launch.wasm`. The adjacent `pengu-launch.json` records checksums
for the image, compiler, imported sources and runtime. The Node host checks
them before using the image. A fresh checkout, a changed input or an
incomplete build runs the dispatcher from source. Rebuild with
`bin/pengu make` to refresh both files. Precompiled Node applications load
the compiler only when they call a compiler service.

## Previous entry points

The SDK and demos now have one command line. From the repository root,
use `bin/pengu make` for the old core build script, `bin/pengu make test`
for the test script and `bin/pengu make demos` for the application build.
Launch either application with `bin/pengu demo frostline --native` or
`bin/pengu demo qwen-chat --node MODEL`. The individual build scripts and
per-demo launchers have been retired. The POSIX and Windows entry points
select the installed host. The recipes live in Pengu.

Run `bin/pengu make inventory --files` for tab-separated records by file.
The count includes tests, comments and blank lines. It classifies `.pg`,
`.pgx` and `.pgl` as Pengu. It skips hidden directories, symlinks, build
outputs and dependencies. Use a source archive for a reproducible count
that excludes any extra files in your working directory.
