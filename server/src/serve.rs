//! Static file server for the generated site.

use axum::extract::{Request, State};
use axum::http::{header, HeaderValue, Uri};
use axum::middleware::{self, Next};
use axum::response::{IntoResponse, Redirect, Response};
use axum::routing::get;
use axum::{Json, Router};
use std::path::PathBuf;
use std::sync::Arc;
use tower_http::compression::CompressionLayer;

use crate::gen::CSP;
use tower_http::services::{ServeDir, ServeFile};

pub async fn run(dist: PathBuf, bind: String) -> Result<(), String> {
    if !dist.join("index.html").exists() {
        return Err(format!(
            "{} does not look like a generated site. Run `gen` first.",
            dist.display()
        ));
    }

    let state = Arc::new(dist.clone());
    let not_found = ServeFile::new(dist.join("404.html"));
    let files = ServeDir::new(&dist)
        .append_index_html_on_directories(true)
        .not_found_service(not_found);

    let app = Router::new()
        .route("/api/health", get(health))
        .fallback_service(files)
        .layer(middleware::from_fn_with_state(
            state.clone(),
            trailing_slash,
        ))
        .layer(middleware::from_fn(cache_headers))
        .layer(middleware::from_fn(security_headers))
        .layer(CompressionLayer::new());

    let listener = tokio::net::TcpListener::bind(&bind)
        .await
        .map_err(|e| format!("could not bind {bind}: {e}"))?;

    println!("Serving {} on http://{bind}", dist.display());

    axum::serve(listener, app)
        .await
        .map_err(|e| format!("server error: {e}"))
}

async fn health() -> Json<serde_json::Value> {
    Json(serde_json::json!({
        "status": "ok",
        "service": "sportfitfile"
    }))
}

/// Redirect `/tools/repair-fit` to `/tools/repair-fit/` so that every page has
/// exactly one canonical URL.
async fn trailing_slash(
    State(dist): State<Arc<PathBuf>>,
    uri: Uri,
    request: Request,
    next: Next,
) -> Response {
    let path = uri.path();
    if path.len() > 1 && !path.ends_with('/') && !path.rsplit('/').next().unwrap_or("").contains('.') {
        let candidate = dist.join(path.trim_start_matches('/')).join("index.html");
        if candidate.is_file() {
            let mut target = format!("{path}/");
            if let Some(query) = uri.query() {
                target.push('?');
                target.push_str(query);
            }
            return Redirect::permanent(&target).into_response();
        }
    }
    next.run(request).await
}

async fn cache_headers(request: Request, next: Next) -> Response {
    let path = request.uri().path().to_string();
    let mut response = next.run(request).await;

    let value = if path.starts_with("/assets/") {
        "public, max-age=31536000, immutable"
    } else if path.starts_with("/api/") {
        "no-store"
    } else {
        "public, max-age=0, must-revalidate"
    };

    response.headers_mut().insert(
        header::CACHE_CONTROL,
        HeaderValue::from_static(value),
    );
    response
}

async fn security_headers(request: Request, next: Next) -> Response {
    let mut response = next.run(request).await;

    if response
        .headers()
        .get(header::CONTENT_TYPE)
        .map(|value| value == "text/html")
        .unwrap_or(false)
    {
        response.headers_mut().insert(
            header::CONTENT_TYPE,
            HeaderValue::from_static("text/html; charset=utf-8"),
        );
    }

    let headers = response.headers_mut();

    headers.insert(
        header::X_CONTENT_TYPE_OPTIONS,
        HeaderValue::from_static("nosniff"),
    );
    headers.insert(
        header::REFERRER_POLICY,
        HeaderValue::from_static("strict-origin-when-cross-origin"),
    );
    headers.insert(
        header::X_FRAME_OPTIONS,
        HeaderValue::from_static("DENY"),
    );
    headers.insert(
        header::CONTENT_SECURITY_POLICY,
        HeaderValue::from_static(CSP),
    );

    response
}
