# Pengu Language Development Rules

## Code Organization

### File Size Limit
- **Maximum 300 lines per file**
- If a file exceeds 300 lines, split it into smaller modules
- This prevents complexity and keeps code maintainable

### Programming Paradigm
- **Functional Programming** approach
- Prefer pure functions
- Immutable data structures where possible
- Avoid side effects in core logic
- Use composition over inheritance

## Code Style

### Language of the project

- Language keywords, public API names, compiler/runtime diagnostic prose, machine
  protocol keys and canonical development documentation are written in **English**.
- Do not introduce Russian keyword aliases or a Russian-only instruction layer.
- Preserve Unicode in application data, string literals, user input and dedicated
  encoding fixtures. English-only tooling is not an ASCII-only data restriction.
- User-supplied paths, names and quoted source excerpts are data; do not translate
  or execute them. Historical evidence remains immutable and is not rewritten.
- New or substantively revised code comments and canonical docs use English.


### Functions
- Keep functions small and focused
- One responsibility per function
- Pure functions preferred (no side effects)
- Use function composition

### Modules
- Each module should have a single, clear purpose
- Maximum 300 lines per module
- Clear exports and minimal dependencies

### Type Safety
- Use Pengu type checking for compiler sources
- Declare types at public boundaries
- Type inference where clear

## Architecture Principles

1. **Modularity**: Small, focused modules
2. **Composability**: Functions compose well
3. **Immutability**: Avoid mutations where possible
4. **Clarity**: Code should be self-documenting
5. **Simplicity**: Prefer simple solutions

## Multithreading Model

### Native Threads, Not Web Workers
- **Thread abstraction**: Like Java/C++ threads, not Web Worker API
- **Compiler-managed**: Compiler handles thread creation, synchronization, memory sharing
- **Automatic parallelization**: Compiler parallelizes operations across thread pool
- **Thread-safe by default**: State mutations are automatically synchronized

### Implementation
- Uses WebAssembly Threads proposal
- SharedArrayBuffer for shared memory
- Atomics API for synchronization
- Compiler generates Web Worker initialization code automatically

### Developer Experience
- Write code as if single-threaded
- Compiler handles all thread management
- No manual Web Worker API calls
- Thread safety guaranteed by compiler

