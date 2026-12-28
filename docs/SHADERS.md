# Shaders in Pengu

The `glsl` target compiles a typed subset of Pengu to source for WebGL 2 or
desktop OpenGL. The graphics driver performs the last compilation and link.
You can inspect the result without launching the game.

```pengu
shader vertex Triangle {
    input(0) position:vec3;
    output uv:vec2;
    function main():void {
        uv=position.xy*.5+.5;
        gpu.position=vec4(position,1.);
    }
}
```

```pengu
shader fragment Color {
    input uv:vec2;
    output color:vec4;
    function main():void {
        let amount:f32=clamp(uv.x,0.,1.);
        color=vec4(amount,uv.y,.25,1.);
    }
}
```

Save the blocks as `triangle.pg` and `color.pg` in the current directory.

```sh
bin/pengu check triangle.pg --target glsl --link color.pg
bin/pengu build triangle.pg --target glsl --profile webgl2 -o triangle.vert
bin/pengu build color.pg --target glsl --profile webgl2 -o color.frag
bin/pengu test tests/shader.test.pg
```

The default profile is `webgl2` (GLSL ES 3.00). Use `gl330` for GLSL 3.30
core or `raw` for a host that installs its own preamble. Build writes a new
file. Use distinct output paths when comparing profiles.

## What is supported

- Declare the stage using `shader vertex`, `shader fragment` or `shader library`.
  Stage entries are parameterless `function main():void`. Declare inputs,
  outputs and read-only uniforms at the top level.
- Use `f32`, `int`, `bool`, vectors such as `vec3` and `ivec2`, square float
  matrices, `texture2D`, `textureArray`, fixed arrays and structs. Floating
  point literals include a decimal point or an exponent.
- Use typed locals and parameters, ordinary expressions, `if`, counted `for`
  loops and function calls. `out` and `inout` arguments require writable
  storage. `gpu.vertexId` and `gpu.position` belong to the vertex stage.
  `gpu.pixel`, `gpu.frontFacing`, derivatives and `discard` belong to fragments.
- Import a shared module with `import "packages/p3d/shaders/filmic.pg";`
  or a local module with `import "./lighting.pg";`. Declarations are visible
  from their definition onward. Repeated imports are included once.
- The front end checks names, constructors, assignments, swizzles, call
  signatures and stage interfaces. It does not implement all GLSL overloads
  or driver-specific limits. Dynamic arrays, strings, host calls and
  ordinary CPU components are outside the shader subset.

The pure [Shader API](../language/packages/shader/index.pg) accepts a source
and an import resolver. [ShaderFiles](../language/packages/shader/files.pg)
reads local files. [Frostline](../demos/frostline/tools/shaders.pg) compiles
and links three pairs of stages during the build. The generated code is
shared by the desktop and browser renderers.
