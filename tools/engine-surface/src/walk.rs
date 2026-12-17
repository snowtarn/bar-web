//! Our module's files read through libclang: what each reaches of the engine.

use crate::places::{Place, Places};
use crate::surface::{Decl, Surface};
use clang::diagnostic::Severity;
use clang::{Entity, EntityKind, EntityVisitResult, Index};
use std::path::Path;

/// Adds to `surface` what `source` (and our headers it includes) reaches of the engine.
pub fn read(
    index: &Index,
    source: &Path,
    args: &[String],
    places: &Places,
    surface: &mut Surface,
) -> Result<(), String> {
    let unit = index
        .parser(source)
        .arguments(args)
        .detailed_preprocessing_record(true)
        .parse()
        .map_err(|e| format!("{}: {e}", source.display()))?;
    let errors: Vec<String> = unit
        .get_diagnostics()
        .iter()
        .filter(|d| d.get_severity() >= Severity::Error)
        .map(|d| d.formatter().format())
        .collect();
    if !errors.is_empty() {
        return Err(format!("{}:\n{}", source.display(), errors.join("\n")));
    }
    for entity in unit.get_entity().get_children() {
        if let Some(Place::Module { path, recoil }) = place_of(&entity, places) {
            note(&entity, &path, recoil, places, surface);
            entity.visit_children(|child, _| {
                if let Some(Place::Module { path, recoil }) = place_of(&child, places) {
                    note(&child, &path, recoil, places, surface);
                }
                EntityVisitResult::Recurse
            });
        }
    }
    Ok(())
}

/// Where an entity of our code is written (a macro's use: where it is used).
fn place_of(entity: &Entity, places: &Places) -> Option<Place> {
    let file = entity.get_location()?.get_expansion_location().file?;
    Some(places.of(&file.get_path()))
}

/// Notes what `entity`, in module file `path`, reaches of the engine.
fn note(entity: &Entity, path: &str, recoil: bool, places: &Places, surface: &mut Surface) {
    let reached = if entity.get_kind() == EntityKind::InclusionDirective {
        included(entity, places)
    } else {
        used(entity, places)
    };
    match reached {
        None => {}
        Some(what) if !recoil => {
            surface
                .outside
                .insert(format!("{path}: {}", what.describe()));
        }
        Some(Reached::Header(header)) => {
            surface.included.insert(header);
        }
        Some(Reached::Decl(decl)) => {
            surface.used.insert(decl);
        }
    }
}

enum Reached {
    Header(String),
    Decl(Decl),
}

impl Reached {
    fn describe(&self) -> String {
        match self {
            Reached::Header(header) => format!("includes {header}"),
            Reached::Decl(decl) => format!("uses {} {} ({})", decl.kind, decl.name, decl.header),
        }
    }
}

fn included(entity: &Entity, places: &Places) -> Option<Reached> {
    match places.of(&entity.get_file()?.get_path()) {
        Place::Engine(header) => Some(Reached::Header(header)),
        _ => None,
    }
}

fn used(entity: &Entity, places: &Places) -> Option<Reached> {
    let reference = entity.get_reference()?;
    // A template's specialization is listed as the template.
    let target = reference
        .get_template()
        .unwrap_or(reference)
        .get_canonical_entity();
    let file = target.get_location()?.get_spelling_location().file?;
    let Place::Engine(header) = places.of(&file.get_path()) else {
        return None;
    };
    if is_implicit_member(&target) {
        return None;
    }
    let kind = kind_of(&target)?;
    Some(Reached::Decl(Decl {
        header,
        ty: type_of(&target, kind),
        kind: kind.into(),
        name: qualified_name(&target),
    }))
}

/// The kind a declaration is listed as; None for namespaces (their members are listed).
fn kind_of(entity: &Entity) -> Option<&'static str> {
    use EntityKind as K;
    Some(match entity.get_kind() {
        K::Namespace | K::NamespaceAlias => return None,
        K::StructDecl | K::ClassDecl | K::UnionDecl | K::ClassTemplate => "type",
        K::ClassTemplatePartialSpecialization => "type",
        K::TypedefDecl | K::TypeAliasDecl | K::TypeAliasTemplateDecl => "type alias",
        K::EnumDecl => "enum",
        K::EnumConstantDecl => "enum constant",
        K::FieldDecl => "field",
        K::VarDecl if is_member(entity) => "static member",
        K::VarDecl => "global",
        K::Method | K::ConversionFunction => "method",
        K::Constructor => "constructor",
        K::Destructor => "destructor",
        K::FunctionDecl | K::FunctionTemplate => "function",
        K::MacroDefinition => "macro",
        _ => "declaration",
    })
}

/// The unnamed field an anonymous union is (its members are listed).
fn is_implicit_member(entity: &Entity) -> bool {
    entity.get_kind() == EntityKind::FieldDecl
        && entity.get_name().is_some_and(|n| n.contains("(anonymous"))
}

fn is_member(entity: &Entity) -> bool {
    entity.get_semantic_parent().is_some_and(|p| {
        matches!(
            p.get_kind(),
            EntityKind::StructDecl | EntityKind::ClassDecl | EntityKind::ClassTemplate
        )
    })
}

/// The type a declaration is listed with: a field's or a variable's, a function's signature.
fn type_of(entity: &Entity, kind: &str) -> String {
    let typed = matches!(
        kind,
        "field" | "static member" | "global" | "method" | "constructor" | "function"
    );
    match entity.get_type() {
        Some(ty) if typed => placeless(&ty.get_display_name()),
        _ => String::new(),
    }
}

fn qualified_name(entity: &Entity) -> String {
    let mut parts = vec![name_of(entity)];
    let mut parent = entity.get_semantic_parent();
    // The translation unit, the outermost parent, is no part of the name.
    while let Some(p) = parent.filter(|p| p.get_semantic_parent().is_some()) {
        if p.get_kind() != EntityKind::LinkageSpec {
            parts.push(name_of(&p));
        }
        parent = p.get_semantic_parent();
    }
    parts.reverse();
    parts.join("::")
}

/// A declaration's name; an unnamed one's is "(unnamed)" (libclang names it by its place).
fn name_of(entity: &Entity) -> String {
    match entity.get_name() {
        Some(name) if !name.starts_with('(') => placeless(&name),
        _ => "(unnamed)".into(),
    }
}

/// `text` without the places libclang names unnamed things by: "(lambda at f.cpp:5:3)" is
/// "(lambda)", so the surface is the same from any checkout and line.
pub fn placeless(text: &str) -> String {
    let mut out = String::new();
    let mut rest = text;
    while let Some(at) = rest.find(" at ") {
        let after = &rest[at + 4..];
        let end = after.find(')').unwrap_or(after.len());
        out.push_str(&rest[..at]);
        if !is_place(&after[..end]) {
            out.push_str(" at ");
            out.push_str(&after[..end]);
        }
        rest = &after[end..];
    }
    out.push_str(rest);
    out
}

/// "<file>:<line>:<column>"
fn is_place(text: &str) -> bool {
    let mut parts = text.rsplitn(3, ':');
    let numbers = parts
        .by_ref()
        .take(2)
        .all(|n| !n.is_empty() && n.bytes().all(|b| b.is_ascii_digit()));
    numbers && parts.next().is_some_and(|file| !file.is_empty())
}

#[cfg(test)]
mod tests {
    use super::placeless;

    #[test]
    fn places_of_unnamed_things_are_left_out() {
        assert_eq!(
            placeless("void (int, (lambda at /r/engine/a.cpp:545:36) &&)"),
            "void (int, (lambda) &&)"
        );
        assert_eq!(
            placeless("float3::(anonymous union at /s/rts/float3.h:861:2)"),
            "float3::(anonymous union)"
        );
    }

    #[test]
    fn other_text_with_at_is_kept() {
        assert_eq!(placeless("(look at this)"), "(look at this)");
    }
}
