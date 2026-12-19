//! Reading .lkey packages (see engine/listenkey_engine/lkey.py for the format).
//!
//! A package is unzipped once into the app cache, keyed by its content hash, so
//! the webview can stream the audio/video files straight from disk.

use serde::Serialize;
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::fs::{self, File};
use std::io::{self, Read};
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Manager};

pub const FORMAT: &str = "listenkey";
pub const FORMAT_VERSION: u64 = 1;

#[derive(Serialize)]
pub struct OpenedLkey {
    /// Folder where the package was unpacked; media paths are relative to it.
    pub dir: PathBuf,
    pub manifest: Value,
    pub analysis: Value,
}

fn hash_file(path: &Path) -> io::Result<String> {
    let mut f = File::open(path)?;
    let mut h = Sha256::new();
    let mut buf = vec![0u8; 1 << 20];
    loop {
        let n = f.read(&mut buf)?;
        if n == 0 {
            break;
        }
        h.update(&buf[..n]);
    }
    Ok(hex::encode(&h.finalize()[..12]))
}

fn read_json(dir: &Path, name: &str) -> Result<Value, String> {
    let text = fs::read_to_string(dir.join(name)).map_err(|e| format!("{name}: {e}"))?;
    serde_json::from_str(&text).map_err(|e| format!("{name}: {e}"))
}

pub fn open(app: &AppHandle, path: &Path) -> Result<OpenedLkey, String> {
    let cache = app.path().app_cache_dir().map_err(|e| e.to_string())?;
    let dir = cache
        .join("lkey")
        .join(hash_file(path).map_err(|e| e.to_string())?);

    if !dir.join("manifest.json").exists() {
        let file = File::open(path).map_err(|e| e.to_string())?;
        let mut zip = zip::ZipArchive::new(file).map_err(|_| "não é um arquivo .lkey válido")?;
        let tmp = dir.with_extension("partial");
        let _ = fs::remove_dir_all(&tmp);
        zip.extract(&tmp).map_err(|e| e.to_string())?;
        fs::rename(&tmp, &dir).map_err(|e| e.to_string())?;
    }

    let manifest = read_json(&dir, "manifest.json")?;
    if manifest["format"] != FORMAT {
        return Err("não é um arquivo .lkey".into());
    }
    if manifest["format_version"].as_u64().unwrap_or(0) > FORMAT_VERSION {
        return Err("este .lkey foi criado por uma versão mais nova do Listenkey".into());
    }
    let analysis = read_json(&dir, "analysis.json")?;
    Ok(OpenedLkey { dir, manifest, analysis })
}
