// Split selected bodies from an already-linked Wasm module. All other bodies,
// including indirect callers, retain their function, table and global indices.
use std::{
    collections::{BTreeMap, HashMap},
    env,
    error::Error,
    fs,
    path::Path,
};
use wasm_encoder::{
    self as enc,
    reencode::{Reencode, RoundtripReencoder},
};
use wasmparser::{ExternalKind, FunctionBody, KnownCustom, Name, Parser, Payload, TypeRef};

type Result<T> = std::result::Result<T, Box<dyn Error>>;

#[derive(Default)]
struct Uses {
    funcs: BTreeMap<u32, u32>,
    tables: BTreeMap<u32, u32>,
    memories: BTreeMap<u32, u32>,
    globals: BTreeMap<u32, u32>,
}

fn number(map: &mut BTreeMap<u32, u32>, key: u32) -> u32 {
    let next = map.len() as u32;
    *map.entry(key).or_insert(next)
}

type Remap = std::result::Result<u32, enc::reencode::Error>;
impl Reencode for Uses {
    type Error = std::convert::Infallible;
    fn function_index(&mut self, old: u32) -> Remap {
        Ok(number(&mut self.funcs, old))
    }
    fn table_index(&mut self, old: u32) -> Remap {
        Ok(number(&mut self.tables, old))
    }
    fn global_index(&mut self, old: u32) -> Remap {
        Ok(number(&mut self.globals, old))
    }
    fn memory_index(&mut self, old: u32) -> Remap {
        Ok(number(&mut self.memories, old))
    }
    // Passive segments and exception tags have module identity.
    fn data_index(&mut self, _: u32) -> Remap {
        Err(enc::reencode::Error::UnexpectedNonCoreModuleSection)
    }
    fn element_index(&mut self, _: u32) -> Remap {
        Err(enc::reencode::Error::UnexpectedNonCoreModuleSection)
    }
    fn tag_index(&mut self, _: u32) -> Remap {
        Err(enc::reencode::Error::UnexpectedNonCoreModuleSection)
    }
}

#[derive(Default)]
struct Source<'a> {
    types: Vec<wasmparser::FuncType>,
    type_bytes: &'a [u8],
    funcs: Vec<u32>,
    tables: Vec<wasmparser::TableType>,
    memories: Vec<wasmparser::MemoryType>,
    globals: Vec<wasmparser::GlobalType>,
    imports: u32,
    exports: enc::ExportSection,
    start: Option<u32>,
    selected: Vec<(u32, FunctionBody<'a>)>,
}

impl<'a> Source<'a> {
    fn read(bytes: &'a [u8], ids: &HashMap<u32, u32>) -> Result<Self> {
        let mut s = Self::default();
        let mut body = 0;
        for payload in Parser::new(0).parse_all(bytes) {
            match payload? {
                Payload::TypeSection(r) => {
                    s.type_bytes = &bytes[r.range()];
                    s.types = r
                        .into_iter_err_on_gc_types()
                        .collect::<std::result::Result<_, _>>()?;
                }
                Payload::ImportSection(r) => {
                    for v in r.into_imports() {
                        match v?.ty {
                            TypeRef::Func(t) | TypeRef::FuncExact(t) => {
                                s.funcs.push(t);
                                s.imports += 1;
                            }
                            TypeRef::Table(t) => s.tables.push(t),
                            TypeRef::Memory(t) => s.memories.push(t),
                            TypeRef::Global(t) => s.globals.push(t),
                            TypeRef::Tag(_) => {}
                        }
                    }
                }
                Payload::FunctionSection(r) => {
                    for t in r {
                        s.funcs.push(t?);
                    }
                }
                Payload::TableSection(r) => {
                    for t in r {
                        s.tables.push(t?.ty);
                    }
                }
                Payload::MemorySection(r) => {
                    for t in r {
                        s.memories.push(t?);
                    }
                }
                Payload::GlobalSection(r) => {
                    for t in r {
                        s.globals.push(t?.ty);
                    }
                }
                Payload::ExportSection(r) => {
                    for e in r {
                        let e = e?;
                        if e.name.starts_with("__pengu_") {
                            return Err("reserved export already present".into());
                        }
                        s.exports
                            .export(e.name, RoundtripReencoder.export_kind(e.kind)?, e.index);
                    }
                }
                Payload::StartSection { func, .. } => s.start = Some(func),
                Payload::CodeSectionEntry(f) => {
                    let index = s.imports + body;
                    body += 1;
                    if ids.contains_key(&index) {
                        s.selected.push((index, f));
                    }
                }
                _ => {}
            }
        }
        if s.selected.len() != ids.len() {
            return Err("selected indices must identify defined functions".into());
        }
        Ok(s)
    }
}

fn list(bytes: &[u8], pattern: &str) -> Result<()> {
    for p in Parser::new(0).parse_all(bytes) {
        match p? {
            Payload::ExportSection(r) => {
                for e in r {
                    let e = e?;
                    if e.kind == ExternalKind::Func && e.name.contains(pattern) {
                        println!("export {} {}", e.index, e.name);
                    }
                }
            }
            Payload::CustomSection(r) => {
                if let KnownCustom::Name(names) = r.as_known() {
                    for subsection in names {
                        if let Name::Function(names) = subsection? {
                            for n in names {
                                let n = n?;
                                if n.name.contains(pattern) {
                                    println!("name {} {}", n.index, n.name);
                                }
                            }
                        }
                    }
                }
            }
            _ => {}
        }
    }
    Ok(())
}

// Imports in each namespace must appear in the order assigned by the reencoder.
fn ordered(map: &BTreeMap<u32, u32>) -> Vec<u32> {
    let mut indices = vec![0; map.len()];
    for (&old, &new) in map {
        indices[new as usize] = old;
    }
    indices
}

// Each shared function keeps its original index for the rest of the client.
// The sidecar imports a second, typed entry into the same dispatch slot.
type Shared = BTreeMap<u32, u32>;

fn subset(s: &mut Source<'_>, slots: &HashMap<u32, u32>, shared: &Shared) -> Result<enc::Module> {
    let mut code = enc::CodeSection::new();
    let mut uses = Uses::default();
    for (_, f) in &s.selected {
        uses.parse_function_body(&mut code, f.clone())?;
    }
    let mut imports = enc::ImportSection::new();
    let mut expose = |kind: enc::ExportKind, index: u32, ty: enc::EntityType, prefix: &str| {
        let name = format!("__pengu_{prefix}{index}");
        let target = if kind == enc::ExportKind::Func {
            shared.get(&index).copied().unwrap_or(index)
        } else {
            index
        };
        s.exports.export(&name, kind, target);
        imports.import("client", &name, ty);
    };
    for id in ordered(&uses.funcs) {
        expose(
            enc::ExportKind::Func,
            id,
            enc::EntityType::Function(s.funcs[id as usize]),
            "f",
        );
    }
    for id in ordered(&uses.globals) {
        expose(
            enc::ExportKind::Global,
            id,
            RoundtripReencoder
                .global_type(s.globals[id as usize])?
                .into(),
            "g",
        );
    }
    for id in ordered(&uses.tables) {
        expose(
            enc::ExportKind::Table,
            id,
            RoundtripReencoder.table_type(s.tables[id as usize])?.into(),
            "t",
        );
    }
    for id in ordered(&uses.memories) {
        expose(
            enc::ExportKind::Memory,
            id,
            RoundtripReencoder
                .memory_type(s.memories[id as usize])?
                .into(),
            "m",
        );
    }
    let mut exports = enc::ExportSection::new();
    if let Some(id) = uses.memories.get(&0) {
        exports.export("memory", enc::ExportKind::Memory, *id);
    }
    if uses.memories.keys().any(|id| *id != 0) {
        return Err("multi-memory events require indexed memory bindings".into());
    }
    let mut funcs = enc::FunctionSection::new();
    for &(id, _) in &s.selected {
        let local = uses.funcs.len() as u32 + funcs.len();
        funcs.function(s.funcs[id as usize]);
        exports.export(
            &format!("__pengu_body_{}", slots[&id]),
            enc::ExportKind::Func,
            local,
        );
        println!("original={id} slot={} subset={local}", slots[&id]);
    }
    let mut m = enc::Module::new();
    m.section(&enc::RawSection {
        id: 1,
        data: s.type_bytes,
    })
    .section(&imports)
    .section(&funcs)
    .section(&exports);
    // ref.func can name an imported function whose original declaration lived
    // in an element segment in the full module. Declare those indices locally.
    if !uses.funcs.is_empty() {
        let mut elements = enc::ElementSection::new();
        let functions = (0..uses.funcs.len() as u32).collect::<Vec<_>>();
        elements.declared(enc::Elements::Functions(functions.into()));
        m.section(&elements);
    }
    m.section(&code);
    Ok(m)
}

fn trampoline(code: &mut enc::CodeSection, s: &Source<'_>, id: u32, slot: u32, table: u32) {
    let ty = s.funcs[id as usize];
    let mut call = enc::Function::new([]);
    for i in 0..s.types[ty as usize].params().len() {
        call.instruction(&enc::Instruction::LocalGet(i as u32));
    }
    call.instruction(&enc::Instruction::I32Const(slot as i32));
    call.instruction(&enc::Instruction::CallIndirect {
        type_index: ty,
        table_index: table,
    });
    call.instruction(&enc::Instruction::End);
    code.function(&call);
}

fn client(
    bytes: &[u8],
    s: &mut Source<'_>,
    slots: &HashMap<u32, u32>,
    shared: &Shared,
) -> Result<enc::Module> {
    let table = s.tables.len() as u32;
    let mut tables = enc::TableSection::new();
    let mut code = enc::CodeSection::new();
    let mut body = 0;
    for p in Parser::new(0).parse_all(bytes) {
        match p? {
            Payload::TableSection(r) => RoundtripReencoder.parse_table_section(&mut tables, r)?,
            Payload::CodeSectionEntry(f) => {
                let id = s.imports + body;
                body += 1;
                if let Some(&slot) = slots.get(&id).filter(|_| !shared.contains_key(&id)) {
                    trampoline(&mut code, s, id, slot, table);
                } else {
                    code.raw(f.as_bytes());
                }
            }
            _ => {}
        }
    }
    let mut functions = enc::FunctionSection::new();
    if !shared.is_empty() {
        for &ty in &s.funcs[s.imports as usize..] {
            functions.function(ty);
        }
        for (&id, &target) in shared {
            debug_assert_eq!(s.imports + functions.len(), target);
            functions.function(s.funcs[id as usize]);
            trampoline(&mut code, s, id, slots[&id], table);
        }
    }
    let count = slots.len() as u64;
    tables.table(enc::TableType {
        element_type: enc::RefType::FUNCREF,
        table64: false,
        minimum: count,
        maximum: Some(count),
        shared: false,
    });
    s.exports
        .export("__pengu_dispatch", enc::ExportKind::Table, table);
    if let Some(start) = s.start {
        s.exports
            .export("__pengu_start", enc::ExportKind::Func, start);
    }
    let mut m = enc::Module::new();
    let mut written_tables = false;
    let mut written_exports = false;
    for p in Parser::new(0).parse_all(bytes) {
        if let Some((id, range)) = p?.as_section() {
            if !written_tables && id >= 4 {
                m.section(&tables);
                written_tables = true;
            }
            if !written_exports && matches!(id, 7..=12) {
                m.section(&s.exports);
                written_exports = true;
            }
            match id {
                3 if !shared.is_empty() => {
                    m.section(&functions);
                }
                4 | 7 | 8 => {}
                10 => {
                    m.section(&code);
                }
                _ => {
                    m.section(&enc::RawSection {
                        id,
                        data: &bytes[range],
                    });
                }
            }
        }
    }
    Ok(m)
}

fn main() -> Result<()> {
    let args = env::args().skip(1).collect::<Vec<_>>();
    if args.len() < 3 {
        return Err(
            "usage: pengu-wasm-extract INPUT --list NAME | INPUT OUTDIR [--subset-only] [--shared-ids FILE] FUNC_INDEX...".into(),
        );
    }
    let bytes = fs::read(&args[0])?;
    if args[1] == "--list" {
        return list(&bytes, &args[2]);
    }
    let mut only_subset = false;
    let mut shared_file = None;
    let mut ids = Vec::new();
    let mut rest = args[2..].iter();
    while let Some(arg) = rest.next() {
        match arg.as_str() {
            "--subset-only" if !only_subset => only_subset = true,
            "--shared-ids" if shared_file.is_none() => {
                shared_file = Some(rest.next().ok_or("missing --shared-ids FILE")?);
            }
            flag if flag.starts_with("--") => {
                return Err(format!("unknown or repeated option {flag}").into())
            }
            _ => ids.push(arg),
        }
    }
    if ids.is_empty() {
        return Err("expected at least one defined function index".into());
    }
    let mut slots = HashMap::new();
    for (slot, id) in ids.iter().enumerate() {
        if slots.insert(id.parse()?, slot as u32).is_some() {
            return Err("duplicate function index".into());
        }
    }
    let mut shared = Shared::new();
    if let Some(file) = shared_file {
        for raw in fs::read_to_string(file)?.split_whitespace() {
            let id = raw.parse()?;
            if !slots.contains_key(&id) {
                return Err(format!("shared function {id} is not selected").into());
            }
            if shared.insert(id, 0).is_some() {
                return Err(format!("duplicate shared function {id}").into());
            }
        }
    }
    let mut source = Source::read(&bytes, &slots)?;
    for (n, target) in shared.values_mut().enumerate() {
        *target = (source.funcs.len() + n).try_into()?;
    }
    let sidecar = subset(&mut source, &slots, &shared)?;
    let dir = Path::new(&args[1]);
    fs::create_dir_all(dir)?;
    fs::write(dir.join("subset.wasm"), sidecar.finish())?;
    if !only_subset {
        let original = client(&bytes, &mut source, &slots, &shared)?;
        fs::write(dir.join("client.wasm"), original.finish())?;
    }
    Ok(())
}
