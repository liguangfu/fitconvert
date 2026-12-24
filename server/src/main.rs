//! sportfitfile.com — static site generator and web server.
//!
//! Usage:
//!   sportfitfile gen     build the site into dist/
//!   sportfitfile serve   serve dist/ (expects `gen` to have run)
//!   sportfitfile all     build, then serve
//!
//! Environment:
//!   PORT   port to listen on (default 8080)
//!   BIND   full bind address, overrides PORT (default 127.0.0.1:$PORT)

mod data;
mod gen;
mod serve;

use std::path::PathBuf;

fn find_root() -> Result<PathBuf, String> {
    let cwd = std::env::current_dir().map_err(|e| format!("could not read the working directory: {e}"))?;
    let parent = cwd.parent().map(|p| p.to_path_buf());

    let mut candidates = vec![cwd];
    if let Some(parent) = parent {
        candidates.push(parent);
    }

    for candidate in candidates {
        if candidate.join("site").join("data").join("site.json").exists() {
            return Ok(candidate);
        }
    }

    Err("could not find the project root (expected site/data/site.json)".to_string())
}

fn bind_address() -> String {
    if let Ok(bind) = std::env::var("BIND") {
        if !bind.trim().is_empty() {
            return bind;
        }
    }
    let port = std::env::var("PORT").unwrap_or_else(|_| "8080".to_string());
    format!("127.0.0.1:{port}")
}

fn build(root: &std::path::Path) -> Result<(), String> {
    let report = gen::run(root)?;
    println!(
        "Generated {} pages and {} assets into {}",
        report.pages,
        report.assets,
        report.dist.display()
    );
    Ok(())
}

fn serve(root: &std::path::Path) -> Result<(), String> {
    let dist = root.join("dist");
    let bind = bind_address();
    let runtime = tokio::runtime::Builder::new_multi_thread()
        .enable_all()
        .build()
        .map_err(|e| format!("could not start the async runtime: {e}"))?;
    runtime.block_on(serve::run(dist, bind))
}

fn dispatch(command: &str) -> Result<(), String> {
    let root = find_root()?;
    match command {
        "gen" => build(&root),
        "serve" => serve(&root),
        "all" => {
            build(&root)?;
            serve(&root)
        }
        other => Err(format!(
            "unknown command `{other}`. Usage: sportfitfile [gen|serve|all]"
        )),
    }
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    let command = args.get(1).map(String::as_str).unwrap_or("all");

    if let Err(err) = dispatch(command) {
        eprintln!("error: {err}");
        std::process::exit(1);
    }
}
