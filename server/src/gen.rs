//! Static site generator: renders every page into `dist/`.

use minijinja::{path_loader, AutoEscape, Environment};
use serde_json::{json, Map, Value};
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};
use walkdir::WalkDir;

use crate::data::{Loaded, Qa, Race, Tool};

const KEEP_NAME: [&str; 2] = ["favicon.svg", "apple-touch-icon.png"];

pub struct Report {
    pub pages: usize,
    pub assets: usize,
    pub dist: PathBuf,
}

pub fn run(root: &Path) -> Result<Report, String> {
    let site_dir = root.join("site");
    let templates_dir = site_dir.join("templates");
    let static_dir = site_dir.join("static");
    let data_dir = site_dir.join("data");
    let dist = root.join("dist");

    let data = crate::data::load(&data_dir)?;

    if dist.exists() {
        fs::remove_dir_all(&dist).map_err(|e| format!("could not clear dist: {e}"))?;
    }
    fs::create_dir_all(&dist).map_err(|e| format!("could not create dist: {e}"))?;

    let assets = copy_assets(&static_dir, &dist)?;

    let mut env = Environment::new();
    env.set_loader(path_loader(&templates_dir));
    env.set_auto_escape_callback(|name| {
        if name.ends_with(".html") {
            AutoEscape::Html
        } else {
            AutoEscape::None
        }
    });

    let today = today();
    let mut sitemap: Vec<(String, f32)> = Vec::new();
    let mut page_count = 0usize;

    let mut ctx = base_context(&data, &assets, &today);

    // Home
    {
        let mut page = page_base(&data.site.name, &data.site.description, "/");
        page["h1"] = json!(data.home.hero_title);
        page["lede"] = json!(data.home.hero_lede);
        page["ogType"] = json!("website");
        page["faq"] = json!(data.home.faq);
        page["jsonld"] = json!([
            jsonld_website(&data),
            jsonld_faq(&data.home.faq)
        ]);
        page["styles"] = json!(assets.get("css/main.css").cloned().unwrap_or_default());
        page["scripts"] = json!(Vec::<String>::new());

        ctx["page"] = page;
        ctx["home"] = json!(data.home);
        ctx["categories"] = json!(grouped_tools(&data));
        ctx["convertPairs"] = json!(pair_cards(&data));

        write(&env, &dist, "pages/home.html", &ctx, "/")?;
        sitemap.push(("/".to_string(), 1.0));
        page_count += 1;
    }

    // All tools index
    {
        let mut page = page_base(
            "All Activity File Tools — Convert, Repair, Edit and Analyse",
            "Every tool on sportfitfile.com, grouped by what it does. Convert FIT, GPX and TCX, repair corrupted files, trim and edit activities, and calculate pace — all in your browser.",
            "/tools/",
        );
        page["h1"] = json!("All tools");
        page["lede"] = json!("Every tool on the site, grouped by what it does.");
        page["jsonld"] = json!([jsonld_breadcrumb(&data.site.base_url, &[
            ("Home".into(), "/".into()),
            ("All tools".into(), String::new()),
        ])]);
        page["styles"] = json!(assets.get("css/main.css").cloned().unwrap_or_default());
        page["scripts"] = json!(Vec::<String>::new());

        ctx["page"] = page;
        ctx["categories"] = json!(grouped_tools(&data));
        ctx["convertPairs"] = json!(pair_cards(&data));
        ctx["paceRaces"] = json!(race_cards(&data));

        write(&env, &dist, "pages/tools-index.html", &ctx, "/tools/")?;
        sitemap.push(("/tools/".to_string(), 0.9));
        page_count += 1;
    }

    // Tool pages
    for tool in &data.tools {
        if tool.slug == "convert" {
            // The converter hub lives at /convert/ and is rendered below.
            continue;
        }
        let path = tool.path.clone();
        let mut page = page_base(&tool.title, &tool.description, &path);
        page["h1"] = json!(tool.h1);
        page["lede"] = json!(tool.lede);
        page["steps"] = json!(tool.steps);
        page["faq"] = json!(tool.faq);
        page["scripts"] = json!(resolve_scripts(&assets, &tool.scripts));
        page["styles"] = json!(assets.get("css/main.css").cloned().unwrap_or_default());
        page["jsonld"] = json!([
            jsonld_webapp(&data, tool),
            jsonld_faq(&tool.faq),
            jsonld_breadcrumb(&data.site.base_url, &[
                ("Home".into(), "/".into()),
                ("All tools".into(), "/tools/".into()),
                (tool.h1.clone(), String::new()),
            ])
        ]);

        ctx["page"] = page;
        ctx["tool"] = json!(tool);
        ctx["breadcrumbs"] = json!([
            {"label": "Home", "href": "/"},
            {"label": "All tools", "href": "/tools/"},
            {"label": tool.h1, "href": null}
        ]);
        ctx["relatedTools"] = json!(related_tools(&data, &tool.related));
        ctx["wbTemplate"] = json!(format!("workbench/{}.html", tool.workbench));
        ctx["wb"] = json!({"from": "", "to": "", "fromName": "", "toName": "", "distance": "", "time": "", "pace": "", "climb": ""});

        write(&env, &dist, "pages/tool.html", &ctx, &path)?;
        sitemap.push((path, 0.9));
        page_count += 1;
    }

    // Converter hub
    {
        let tool = data
            .tool("convert")
            .ok_or_else(|| "tools.json is missing the convert tool".to_string())?;
        let path = "/convert/".to_string();
        let mut page = page_base(&tool.title, &tool.description, &path);
        page["h1"] = json!(tool.h1);
        page["lede"] = json!(tool.lede);
        page["steps"] = json!(tool.steps);
        page["faq"] = json!(tool.faq);
        page["scripts"] = json!(resolve_scripts(&assets, &tool.scripts));
        page["styles"] = json!(assets.get("css/main.css").cloned().unwrap_or_default());
        page["jsonld"] = json!([
            jsonld_webapp(&data, tool),
            jsonld_faq(&tool.faq),
            jsonld_breadcrumb(&data.site.base_url, &[
                ("Home".into(), "/".into()),
                ("Convert".into(), String::new()),
            ])
        ]);

        ctx["page"] = page;
        ctx["tool"] = json!(tool);
        ctx["breadcrumbs"] = json!([
            {"label": "Home", "href": "/"},
            {"label": "Convert", "href": null}
        ]);
        ctx["relatedTools"] = json!(related_tools(&data, &tool.related));
        ctx["wbTemplate"] = json!("workbench/convert.html");
        ctx["wb"] = json!({"from": "", "to": "", "fromName": "", "toName": ""});

        write(&env, &dist, "pages/tool.html", &ctx, &path)?;
        sitemap.push((path, 0.9));
        page_count += 1;
    }

    // Conversion pair pages
    for pair in &data.convert.pairs {
        let slug = format!("{}-to-{}", pair.from, pair.to);
        let path = format!("/convert/{slug}/");
        let from_name = format_name(&data, &pair.from);
        let to_name = format_name(&data, &pair.to);
        let tool = data
            .tool("convert")
            .ok_or_else(|| "tools.json is missing the convert tool".to_string())?;

        let mut page = page_base(&pair.title, &pair.description, &path);
        page["h1"] = json!(pair.h1);
        page["lede"] = json!(pair.lede);
        page["steps"] = json!(tool.steps);
        page["faq"] = json!(pair.faq);
        page["scripts"] = json!(resolve_scripts(&assets, &tool.scripts));
        page["styles"] = json!(assets.get("css/main.css").cloned().unwrap_or_default());
        page["jsonld"] = json!([
            jsonld_webapp_named(&data, &pair.h1, &path, &pair.description),
            jsonld_faq(&pair.faq),
            jsonld_breadcrumb(&data.site.base_url, &[
                ("Home".into(), "/".into()),
                ("Convert".into(), "/convert/".into()),
                (pair.h1.clone(), String::new()),
            ])
        ]);

        ctx["page"] = page;
        ctx["tool"] = json!(tool);
        ctx["breadcrumbs"] = json!([
            {"label": "Home", "href": "/"},
            {"label": "Convert", "href": "/convert/"},
            {"label": pair.h1, "href": null}
        ]);
        ctx["relatedTools"] = json!(related_tools(&data, &tool.related));
        ctx["wbTemplate"] = json!("workbench/convert.html");
        ctx["wb"] = json!({
            "from": pair.from,
            "to": pair.to,
            "fromName": from_name,
            "toName": to_name
        });

        write(&env, &dist, "pages/tool.html", &ctx, &path)?;
        sitemap.push((path, 0.8));
        page_count += 1;
    }

    // Pace pages
    page_count += render_pace(&env, &dist, &data, &assets, &mut ctx, &mut sitemap)?;

    // About and privacy
    for (path, title, description, h1, lede) in [
        (
            "/about/",
            "About sportfitfile.com — Browser-Based Activity File Tools",
            "How sportfitfile.com works, why files never leave your browser, and how the FIT codec keeps your data intact.",
            "About sportfitfile.com",
            "Browser-based tools for the activity files that sports watches and bike computers write.",
        ),
        (
            "/privacy/",
            "Privacy — Your Activity Files Never Leave Your Device",
            "No uploads, no cookies, no third-party analytics. Read exactly what sportfitfile.com does and does not collect.",
            "Privacy",
            "Your activity files never leave your device, and this site does not track you.",
        ),
    ] {
        let mut page = page_base(title, description, path);
        page["h1"] = json!(h1);
        page["lede"] = json!(lede);
        page["styles"] = json!(assets.get("css/main.css").cloned().unwrap_or_default());
        page["scripts"] = json!(Vec::<String>::new());
        ctx["page"] = page;
        write(&env, &dist, if path == "/about/" { "pages/about.html" } else { "pages/privacy.html" }, &ctx, path)?;
        sitemap.push((path.to_string(), 0.4));
        page_count += 1;
    }

    // 404
    {
        let mut page = page_base("Page not found", "The page you asked for does not exist.", "/404.html");
        page["noindex"] = json!(true);
        page["h1"] = json!("Page not found");
        page["lede"] = json!("");
        page["styles"] = json!(assets.get("css/main.css").cloned().unwrap_or_default());
        page["scripts"] = json!(Vec::<String>::new());
        ctx["page"] = page;
        ctx["popularTools"] = json!(related_tools(&data, &["convert", "repair-fit", "trim", "viewer", "pace-calculator", "merge"]));
        write(&env, &dist, "pages/404.html", &ctx, "/404.html")?;
        page_count += 1;
    }

    write_sitemap(&dist, &data.site.base_url, &sitemap, &today)?;
    write_robots(&dist, &data.site.base_url)?;
    write_headers(&dist)?;

    Ok(Report {
        pages: page_count,
        assets: assets.len(),
        dist,
    })
}

/* ------------------------------------------------------------------ *
 * Pace pages
 * ------------------------------------------------------------------ */

fn render_pace(
    env: &Environment,
    dist: &Path,
    data: &Loaded,
    assets: &HashMap<String, String>,
    ctx: &mut Value,
    sitemap: &mut Vec<(String, f32)>,
) -> Result<usize, String> {
    let mut count = 0usize;
    let calculator = data
        .tool("pace-calculator")
        .ok_or_else(|| "tools.json is missing the pace-calculator tool".to_string())?;
    let scripts = resolve_scripts(assets, &calculator.scripts);
    let styles = assets.get("css/main.css").cloned().unwrap_or_default();

    let mut races_out: Vec<Value> = Vec::new();

    for race in &data.pace.races {
        // First pass: work out every goal time for this race.
        let mut goals: Vec<Goal> = Vec::new();
        for &seconds in &race.times {
            let pace_per_km = seconds as f64 / race.meters * 1000.0;
            let pace_per_mile = seconds as f64 / race.meters * 1609.344;
            goals.push(Goal {
                seconds,
                slug: format!("{}-in-{}", race.slug, time_slug(seconds)),
                time_label: clock(seconds),
                pace_label: pace(pace_per_km),
                pace_mile_label: pace(pace_per_mile),
                distance_label: format!("{:.3}", race.meters / 1000.0),
                speed_label: format!("{:.2}", (race.meters / 1000.0) / (seconds as f64 / 3600.0)),
            });
        }

        let race_value = json!({
            "slug": race.slug,
            "name": race.name,
            "title": race.title,
            "meters": race.meters,
            "distanceLabel": format!("{:.3} km", race.meters / 1000.0),
            "count": goals.len(),
            "fastest": goals.first().map(|g| g.time_label.clone()).unwrap_or_default(),
            "slowest": goals.last().map(|g| g.time_label.clone()).unwrap_or_default(),
            "pages": goals.iter().map(|goal| json!({
                "path": format!("/pace/{}/", goal.slug),
                "timeLabel": goal.time_label,
                "paceLabel": goal.pace_label,
                "paceMileLabel": goal.pace_mile_label
            })).collect::<Vec<Value>>()
        });

        // Second pass: render one page per goal time.
        for goal in &goals {
            let path = format!("/pace/{}/", goal.slug);
            let replacements: Vec<(&str, String)> = vec![
                ("race", race.name.clone()),
                ("raceTitle", race.title.clone()),
                ("time", goal.time_label.clone()),
                ("pace", goal.pace_label.clone()),
                ("paceMile", goal.pace_mile_label.clone()),
                ("distance", goal.distance_label.clone()),
            ];

            let title = fill(&data.pace.page_title, &replacements);
            let description = fill(&data.pace.page_description, &replacements);
            let h1 = fill(&data.pace.page_h1, &replacements);
            let lede = fill(&data.pace.page_lede, &replacements);
            let faq: Vec<Qa> = data
                .pace
                .faq
                .iter()
                .map(|item| Qa {
                    q: fill(&item.q, &replacements),
                    a: fill(&item.a, &replacements),
                })
                .collect();

            let (splits, partial, partial_label) = build_splits(race, goal.seconds);

            let mut page = page_base(&title, &description, &path);
            page["h1"] = json!(h1);
            page["lede"] = json!(lede);
            page["faq"] = json!(faq);
            page["scripts"] = json!(scripts);
            page["styles"] = json!(styles);
            page["jsonld"] = json!([
                jsonld_faq(&faq),
                jsonld_breadcrumb(&data.site.base_url, &[
                    ("Home".into(), "/".into()),
                    ("Pace charts".into(), "/pace/".into()),
                    (race.title.clone(), format!("/pace/{}/", race.slug)),
                    (goal.time_label.clone(), String::new()),
                ])
            ]);

            ctx["page"] = page;
            ctx["race"] = race_value.clone();
            ctx["timeLabel"] = json!(goal.time_label);
            ctx["paceLabel"] = json!(goal.pace_label);
            ctx["paceMileLabel"] = json!(goal.pace_mile_label);
            ctx["distanceLabel"] = json!(goal.distance_label);
            ctx["speedLabel"] = json!(goal.speed_label);
            ctx["splits"] = json!(splits);
            ctx["partial"] = json!(partial);
            ctx["partialLabel"] = json!(partial_label);
            ctx["wbTemplate"] = json!("workbench/pace-calculator.html");
            ctx["wb"] = json!({
                "distance": race.meters.to_string(),
                "time": goal.seconds.to_string(),
                "pace": "",
                "climb": "",
                "from": "",
                "to": "",
                "fromName": "",
                "toName": ""
            });
            ctx["paceRaces"] = json!(Vec::<Value>::new());

            write(env, dist, "pages/pace-page.html", ctx, &path)?;
            sitemap.push((path, 0.7));
            count += 1;
        }

        races_out.push(race_value.clone());

        // Race index page
        let race_path = format!("/pace/{}/", race.slug);
        let mut page = page_base(
            &format!("{} Pace Chart — Goal Times, Pace and Splits", race.title),
            &format!(
                "Every goal time for the {}, with the pace you need per kilometre and per mile and the split for each kilometre.",
                race.name
            ),
            &race_path,
        );
        page["h1"] = json!(format!("{} pace charts", race.title));
        page["lede"] = json!(format!(
            "Choose a goal time for the {}. Every page shows the pace you need and the split for each kilometre.",
            race.name
        ));
        page["styles"] = json!(styles);
        page["scripts"] = json!(Vec::<String>::new());
        page["jsonld"] = json!([jsonld_breadcrumb(&data.site.base_url, &[
            ("Home".into(), "/".into()),
            ("Pace charts".into(), "/pace/".into()),
            (race.title.clone(), String::new()),
        ])]);

        ctx["page"] = page;
        ctx["race"] = race_value;
        ctx["paceRaces"] = json!(races_out);

        write(env, dist, "pages/pace-race.html", ctx, &race_path)?;
        sitemap.push((race_path, 0.7));
        count += 1;
    }

    // Pace hub
    {
        let mut page = page_base(
            "Race Pace Charts — Marathon, Half, 10K, 5K and 50K",
            "Goal times for the marathon, half marathon, 10K, 5K and 50K, each with the pace you need and the split for every kilometre.",
            "/pace/",
        );
        page["h1"] = json!("Race pace charts");
        page["lede"] = json!("Pick a distance, then a goal time.");
        page["styles"] = json!(styles);
        page["scripts"] = json!(Vec::<String>::new());
        page["jsonld"] = json!([jsonld_breadcrumb(&data.site.base_url, &[
            ("Home".into(), "/".into()),
            ("Pace charts".into(), String::new()),
        ])]);

        ctx["page"] = page;
        ctx["paceRaces"] = json!(races_out);

        write(env, dist, "pages/pace-index.html", ctx, "/pace/")?;
        sitemap.push(("/pace/".to_string(), 0.8));
        count += 1;
    }

    Ok(count)
}

struct Goal {
    seconds: u32,
    slug: String,
    time_label: String,
    pace_label: String,
    pace_mile_label: String,
    distance_label: String,
    speed_label: String,
}

fn build_splits(race: &Race, seconds: u32) -> (Vec<Value>, bool, String) {
    let mut rows = Vec::new();
    let full = (race.meters / 1000.0).floor() as u32;
    let pace_per_km = seconds as f64 / race.meters * 1000.0;

    for km in 1..=full {
        let cumulative = (km as f64 * pace_per_km).round() as u32;
        rows.push(json!({
            "km": km,
            "split": clock(pace_per_km.round() as u32),
            "cumulative": clock(cumulative)
        }));
    }

    let remainder = race.meters / 1000.0 - full as f64;
    let has_partial = remainder > 0.001;
    if has_partial {
        let previous = (full as f64 * pace_per_km).round() as u32;
        rows.push(json!({
            "km": format!("{:.3}", full as f64 + remainder),
            "split": clock(seconds.saturating_sub(previous)),
            "cumulative": clock(seconds)
        }));
    }

    (rows, has_partial, format!("{remainder:.3}"))
}

/* ------------------------------------------------------------------ *
 * Context helpers
 * ------------------------------------------------------------------ */

fn base_context(data: &Loaded, _assets: &HashMap<String, String>, today: &(i64, u32, u32)) -> Value {
    let mut site = serde_json::to_value(&data.site).unwrap_or(Value::Null);
    site["year"] = json!(today.0);
    json!({ "site": site })
}

fn page_base(title: &str, description: &str, path: &str) -> Value {
    let mut page = Map::new();
    page.insert("title".into(), json!(title));
    page.insert("description".into(), json!(description));
    page.insert("path".into(), json!(path));
    page.insert("ogType".into(), json!("website"));
    page.insert("h1".into(), json!(""));
    page.insert("lede".into(), json!(""));
    page.insert("scripts".into(), json!(Vec::<String>::new()));
    page.insert("jsonld".into(), json!(Vec::<String>::new()));
    page.insert("steps".into(), json!(Vec::<Value>::new()));
    page.insert("faq".into(), json!(Vec::<Value>::new()));
    page.insert("noindex".into(), json!(false));
    Value::Object(page)
}

fn grouped_tools(data: &Loaded) -> Vec<Value> {
    data.site
        .categories
        .iter()
        .map(|category| {
            let tools: Vec<&Tool> = data
                .tools
                .iter()
                .filter(|tool| tool.category == category.id)
                .collect();
            json!({
                "id": category.id,
                "name": category.name,
                "blurb": category.blurb,
                "tools": tools
            })
        })
        .collect()
}

fn pair_cards(data: &Loaded) -> Vec<Value> {
    data.convert
        .pairs
        .iter()
        .map(|pair| {
            json!({
                "slug": format!("{}-to-{}", pair.from, pair.to),
                "fromName": format_name(data, &pair.from),
                "toName": format_name(data, &pair.to),
                "blurb": pair.lede
            })
        })
        .collect()
}

fn race_cards(data: &Loaded) -> Vec<Value> {
    data.pace
        .races
        .iter()
        .map(|race| {
            json!({
                "slug": race.slug,
                "title": race.title,
                "count": race.times.len()
            })
        })
        .collect()
}

fn related_tools<S: AsRef<str>>(data: &Loaded, slugs: &[S]) -> Vec<Value> {
    slugs
        .iter()
        .filter_map(|slug| data.tool(slug.as_ref()))
        .map(|tool| {
            json!({
                "path": tool.path,
                "h1": tool.h1,
                "lede": tool.lede
            })
        })
        .collect()
}

fn format_name(data: &Loaded, key: &str) -> String {
    data.convert
        .formats
        .get(key)
        .map(|f| f.name.clone())
        .unwrap_or_else(|| key.to_uppercase())
}

fn resolve_scripts(assets: &HashMap<String, String>, scripts: &[String]) -> Vec<String> {
    scripts
        .iter()
        .map(|script| {
            assets
                .get(&format!("js/{script}"))
                .cloned()
                .unwrap_or_else(|| format!("/js/{script}"))
        })
        .collect()
}

fn fill(template: &str, replacements: &[(&str, String)]) -> String {
    let mut out = template.to_string();
    for (key, value) in replacements {
        out = out.replace(&format!("{{{key}}}"), value);
    }
    out
}

/* ------------------------------------------------------------------ *
 * Structured data
 * ------------------------------------------------------------------ */

fn jsonld_website(data: &Loaded) -> String {
    json!({
        "@context": "https://schema.org",
        "@type": "WebSite",
        "name": data.site.name,
        "url": data.site.base_url,
        "description": data.site.description
    })
    .to_string()
}

fn jsonld_webapp(data: &Loaded, tool: &Tool) -> String {
    jsonld_webapp_named(data, &tool.h1, &tool.path, &tool.description)
}

fn jsonld_webapp_named(data: &Loaded, name: &str, path: &str, description: &str) -> String {
    json!({
        "@context": "https://schema.org",
        "@type": "WebApplication",
        "name": name,
        "url": format!("{}{}", data.site.base_url, path),
        "description": description,
        "applicationCategory": "UtilitiesApplication",
        "operatingSystem": "Any",
        "browserRequirements": "Requires JavaScript",
        "isAccessibleForFree": true,
        "offers": {
            "@type": "Offer",
            "price": "0",
            "priceCurrency": "USD"
        }
    })
    .to_string()
}

fn jsonld_faq(faq: &[Qa]) -> String {
    json!({
        "@context": "https://schema.org",
        "@type": "FAQPage",
        "mainEntity": faq.iter().map(|item| json!({
            "@type": "Question",
            "name": item.q,
            "acceptedAnswer": {
                "@type": "Answer",
                "text": item.a
            }
        })).collect::<Vec<Value>>()
    })
    .to_string()
}

fn jsonld_breadcrumb(base_url: &str, items: &[(String, String)]) -> String {
    json!({
        "@context": "https://schema.org",
        "@type": "BreadcrumbList",
        "itemListElement": items.iter().enumerate().map(|(index, (label, href))| {
            let mut entry = json!({
                "@type": "ListItem",
                "position": index + 1,
                "name": label
            });
            if !href.is_empty() {
                entry["item"] = json!(format!("{base_url}{href}"));
            }
            entry
        }).collect::<Vec<Value>>()
    })
    .to_string()
}

/* ------------------------------------------------------------------ *
 * Output
 * ------------------------------------------------------------------ */

fn write(
    env: &Environment,
    dist: &Path,
    template: &str,
    ctx: &Value,
    url_path: &str,
) -> Result<(), String> {
    let tmpl = env
        .get_template(template)
        .map_err(|e| format!("template {template}: {e}"))?;
    let html = tmpl
        .render(ctx)
        .map_err(|e| format!("render {template} ({url_path}): {e}"))?;

    if url_path.ends_with(".html") {
        let file = dist.join(url_path.trim_start_matches('/'));
        if let Some(parent) = file.parent() {
            fs::create_dir_all(parent)
                .map_err(|e| format!("could not create {}: {e}", parent.display()))?;
        }
        return fs::write(&file, html)
            .map_err(|e| format!("could not write {url_path}: {e}"));
    }

    let rel = url_path.trim_matches('/');
    let dir = if rel.is_empty() {
        dist.to_path_buf()
    } else {
        dist.join(rel)
    };
    fs::create_dir_all(&dir).map_err(|e| format!("could not create {}: {e}", dir.display()))?;
    fs::write(dir.join("index.html"), html)
        .map_err(|e| format!("could not write {url_path}: {e}"))?;
    Ok(())
}

fn write_sitemap(
    dist: &Path,
    base_url: &str,
    entries: &[(String, f32)],
    today: &(i64, u32, u32),
) -> Result<(), String> {
    let lastmod = format!("{:04}-{:02}-{:02}", today.0, today.1, today.2);
    let mut out = String::from("<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n");
    out.push_str("<urlset xmlns=\"http://www.sitemaps.org/schemas/sitemap/0.9\">\n");
    for (path, priority) in entries {
        out.push_str("  <url>\n");
        out.push_str(&format!("    <loc>{base_url}{path}</loc>\n"));
        out.push_str(&format!("    <lastmod>{lastmod}</lastmod>\n"));
        out.push_str(&format!("    <priority>{priority:.1}</priority>\n"));
        out.push_str("  </url>\n");
    }
    out.push_str("</urlset>\n");
    fs::write(dist.join("sitemap.xml"), out).map_err(|e| format!("could not write sitemap: {e}"))
}

fn write_robots(dist: &Path, base_url: &str) -> Result<(), String> {
    let body = format!(
        "User-agent: *\nAllow: /\n\nSitemap: {base_url}/sitemap.xml\n"
    );
    fs::write(dist.join("robots.txt"), body).map_err(|e| format!("could not write robots.txt: {e}"))
}

/// Content-Security-Policy shared by the Rust server and the generated
/// `_headers` file, so a self-hosted deployment and Cloudflare Pages send the
/// same policy.
pub const CSP: &str = "default-src 'self'; \
base-uri 'self'; \
form-action 'self'; \
object-src 'none'; \
frame-ancestors 'none'; \
script-src 'self' https://map.qq.com; \
style-src 'self' 'unsafe-inline'; \
img-src 'self' data: blob: https://*.qq.com https://*.map.qq.com; \
font-src 'self'; \
connect-src 'self' https://map.qq.com https://*.map.qq.com https://apis.map.qq.com";

/// Writes the Cloudflare Pages `_headers` file.
///
/// Pages serves the same `dist/` directory, but the Rust server is not in the
/// request path there, so the cache strategy and security headers it sets have
/// to be declared here instead.
///
/// Two rules on purpose: `/*` carries security headers only, and `/assets/*`
/// carries the cache header. `_headers` merges values when two matching rules
/// set the same header, so putting `Cache-Control` in both would produce a
/// broken combined value.
fn write_headers(dist: &Path) -> Result<(), String> {
    let body = format!(
        "# Generated by sportfitfile gen. Do not edit by hand.\n\
         #\n\
         # Cloudflare Pages reads this from the published directory.\n\
         # Syntax errors fail silently, so verify after deploying:\n\
         #   curl -sI https://sportfitfile.com/ | grep -i 'content-security\\|x-content-type'\n\
         #\n\
         # Limits: 100 rules, 2000 characters per line, one `*` per pattern.\n\
         #\n\
         # Pages already sends `Cache-Control: public, max-age=0, must-revalidate`\n\
         # for everything else, which is what HTML should get. Only the\n\
         # content-hashed assets under /assets/ need a different policy.\n\
         \n\
         /*\n\
         \x20 X-Content-Type-Options: nosniff\n\
         \x20 Referrer-Policy: strict-origin-when-cross-origin\n\
         \x20 X-Frame-Options: DENY\n\
         \x20 Content-Security-Policy: {csp}\n\
         \n\
         /assets/*\n\
         \x20 Cache-Control: public, max-age=31536000, immutable\n",
        csp = CSP
    );

    if body.lines().any(|line| line.chars().count() > 2000) {
        return Err("a _headers line exceeds the Cloudflare 2000 character limit".to_string());
    }

    fs::write(dist.join("_headers"), body)
        .map_err(|e| format!("could not write _headers: {e}"))
}

fn copy_assets(static_dir: &Path, dist: &Path) -> Result<HashMap<String, String>, String> {
    let mut map = HashMap::new();
    for entry in WalkDir::new(static_dir) {
        let entry = entry.map_err(|e| format!("could not walk assets: {e}"))?;
        if !entry.file_type().is_file() {
            continue;
        }
        let rel = entry
            .path()
            .strip_prefix(static_dir)
            .map_err(|e| format!("bad asset path: {e}"))?;
        let rel_str = rel.to_string_lossy().replace('\\', "/");
        let bytes = fs::read(entry.path())
            .map_err(|e| format!("could not read {}: {e}", entry.path().display()))?;

        let out_rel = if KEEP_NAME.contains(&rel_str.as_str()) {
            rel_str.clone()
        } else {
            hashed(&rel_str, &bytes)
        };

        let dest = dist.join(&out_rel);
        if let Some(parent) = dest.parent() {
            fs::create_dir_all(parent)
                .map_err(|e| format!("could not create {}: {e}", parent.display()))?;
        }
        fs::write(&dest, &bytes)
            .map_err(|e| format!("could not write {}: {e}", dest.display()))?;
        map.insert(rel_str, format!("/{out_rel}"));
    }
    Ok(map)
}

fn hashed(rel: &str, bytes: &[u8]) -> String {
    let mut hasher = Sha256::new();
    hasher.update(bytes);
    let digest = hasher.finalize();
    let hash: String = digest.iter().take(4).map(|b| format!("{b:02x}")).collect();

    let path = Path::new(rel);
    let stem = path
        .file_stem()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_else(|| "file".to_string());
    let ext = path
        .extension()
        .map(|e| e.to_string_lossy().to_string())
        .unwrap_or_default();
    let dir = path
        .parent()
        .map(|p| p.to_string_lossy().replace('\\', "/"))
        .unwrap_or_default();

    if dir.is_empty() {
        format!("assets/{stem}.{hash}.{ext}")
    } else {
        format!("assets/{dir}/{stem}.{hash}.{ext}")
    }
}

/* ------------------------------------------------------------------ *
 * Time helpers
 * ------------------------------------------------------------------ */

fn clock(seconds: u32) -> String {
    let h = seconds / 3600;
    let m = (seconds % 3600) / 60;
    let s = seconds % 60;
    if h > 0 {
        format!("{h}:{m:02}:{s:02}")
    } else {
        format!("{m}:{s:02}")
    }
}

fn pace(seconds_per_unit: f64) -> String {
    let total = seconds_per_unit.round() as u32;
    let m = total / 60;
    let s = total % 60;
    format!("{m}:{s:02}")
}

fn time_slug(seconds: u32) -> String {
    let h = seconds / 3600;
    let m = (seconds % 3600) / 60;
    if h > 0 {
        if m == 0 {
            format!("{h}h")
        } else {
            format!("{h}h{m:02}")
        }
    } else {
        format!("{m}min")
    }
}

/// Today's date in UTC as (year, month, day).
fn today() -> (i64, u32, u32) {
    let secs = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let days = (secs / 86400) as i64;
    let z = days + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = (doy - (153 * mp + 2) / 5 + 1) as u32;
    let m = if mp < 10 { mp + 3 } else { mp - 9 } as u32;
    let year = if m <= 2 { y + 1 } else { y };
    (year, m, d)
}
