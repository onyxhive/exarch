use std::process::Command;

const MACOS: &str = "macos";
const COMPILER_RUNTIME: &str = "clang_rt.osx";

fn clang_resource_dir() -> Option<String> {
    let output = Command::new("clang").arg("--print-resource-dir").output().ok()?;
    let directory = String::from_utf8(output.stdout).ok()?;
    Some(directory.trim().to_string()).filter(|directory| !directory.is_empty())
}

fn link_compiler_runtime_for_metal_availability_checks() {
    let Some(resource_dir) = clang_resource_dir() else { return };
    println!("cargo:rustc-link-search=native={resource_dir}/lib/darwin");
    println!("cargo:rustc-link-lib=static={COMPILER_RUNTIME}");
}

fn main() {
    println!("cargo:rerun-if-changed=build.rs");
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok(MACOS) {
        link_compiler_runtime_for_metal_availability_checks();
    }
}
