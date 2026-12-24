//! Data loading for the site generator.

use serde::{Deserialize, Serialize};
use std::fs;
use std::path::Path;

#[derive(Debug, Deserialize, Serialize, Clone)]
pub struct Site {
    pub name: String,
    pub domain: String,
    #[serde(rename = "baseUrl")]
    pub base_url: String,
    pub tagline: String,
    pub description: String,
    pub locale: String,
    #[serde(rename = "themeColor")]
    pub theme_color: String,
    pub nav: Vec<Link>,
    pub categories: Vec<Category>,
    pub footer: Footer,
}

#[derive(Debug, Deserialize, Serialize, Clone)]
pub struct Link {
    pub label: String,
    pub href: String,
}

#[derive(Debug, Deserialize, Serialize, Clone)]
pub struct Category {
    pub id: String,
    pub name: String,
    pub blurb: String,
}

#[derive(Debug, Deserialize, Serialize, Clone)]
pub struct Footer {
    pub columns: Vec<FooterColumn>,
    pub note: String,
}

#[derive(Debug, Deserialize, Serialize, Clone)]
pub struct FooterColumn {
    pub title: String,
    pub links: Vec<Link>,
}

#[derive(Debug, Deserialize, Serialize, Clone)]
pub struct Tool {
    pub slug: String,
    pub path: String,
    pub category: String,
    pub badge: String,
    pub title: String,
    pub description: String,
    pub h1: String,
    pub lede: String,
    pub workbench: String,
    pub scripts: Vec<String>,
    pub steps: Vec<Step>,
    pub faq: Vec<Qa>,
    pub related: Vec<String>,
}

#[derive(Debug, Deserialize, Serialize, Clone)]
pub struct Step {
    pub title: String,
    pub text: String,
}

#[derive(Debug, Deserialize, Serialize, Clone)]
pub struct Qa {
    pub q: String,
    pub a: String,
}

#[derive(Debug, Deserialize, Serialize, Clone)]
pub struct ConvertData {
    pub formats: std::collections::BTreeMap<String, FormatInfo>,
    pub pairs: Vec<ConvertPair>,
}

#[derive(Debug, Deserialize, Serialize, Clone)]
pub struct FormatInfo {
    pub name: String,
    pub long: String,
}

#[derive(Debug, Deserialize, Serialize, Clone)]
pub struct ConvertPair {
    pub from: String,
    pub to: String,
    pub title: String,
    pub description: String,
    pub h1: String,
    pub lede: String,
    pub faq: Vec<Qa>,
}

#[derive(Debug, Deserialize, Serialize, Clone)]
pub struct PaceData {
    pub races: Vec<Race>,
    #[serde(rename = "pageTitle")]
    pub page_title: String,
    #[serde(rename = "pageDescription")]
    pub page_description: String,
    #[serde(rename = "pageH1")]
    pub page_h1: String,
    #[serde(rename = "pageLede")]
    pub page_lede: String,
    pub faq: Vec<Qa>,
}

#[derive(Debug, Deserialize, Serialize, Clone)]
pub struct Race {
    pub slug: String,
    pub name: String,
    pub title: String,
    pub meters: f64,
    pub times: Vec<u32>,
}

#[derive(Debug, Deserialize, Serialize, Clone)]
pub struct HomeData {
    #[serde(rename = "heroTitle")]
    pub hero_title: String,
    #[serde(rename = "heroLede")]
    pub hero_lede: String,
    #[serde(rename = "primaryCta")]
    pub primary_cta: Link,
    #[serde(rename = "secondaryCta")]
    pub secondary_cta: Link,
    pub trust: Vec<String>,
    pub features: Vec<Feature>,
    pub faq: Vec<Qa>,
}

#[derive(Debug, Deserialize, Serialize, Clone)]
pub struct Feature {
    pub title: String,
    pub text: String,
}

fn read_json<T: for<'de> Deserialize<'de>>(path: &Path) -> Result<T, String> {
    let raw = fs::read_to_string(path)
        .map_err(|e| format!("could not read {}: {e}", path.display()))?;
    serde_json::from_str(&raw).map_err(|e| format!("could not parse {}: {e}", path.display()))
}

pub fn load(data_dir: &Path) -> Result<Loaded, String> {
    Ok(Loaded {
        site: read_json(&data_dir.join("site.json"))?,
        tools: read_json(&data_dir.join("tools.json"))?,
        convert: read_json(&data_dir.join("convert.json"))?,
        pace: read_json(&data_dir.join("pace.json"))?,
        home: read_json(&data_dir.join("home.json"))?,
    })
}

pub struct Loaded {
    pub site: Site,
    pub tools: Vec<Tool>,
    pub convert: ConvertData,
    pub pace: PaceData,
    pub home: HomeData,
}

impl Loaded {
    pub fn tool(&self, slug: &str) -> Option<&Tool> {
        self.tools.iter().find(|t| t.slug == slug)
    }
}
