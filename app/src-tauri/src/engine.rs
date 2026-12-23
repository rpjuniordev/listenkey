//! Desktop only (Listenkey Editor): runs the Python analysis engine.
//!
//! The Windows installer carries everything the engine needs (see tauri.windows.conf.json):
//! a standalone Python, ffmpeg and the engine code. The first time, `setup` creates a
//! virtualenv in the user's data folder and installs the libraries and models into it; the
//! engine code itself is always the one shipped with the app, so it updates with the app.
//! The Linux packages carry the same, with Python and ffmpeg inside motor-linux.tar.gz:
//! `setup` unpacks it next to the virtualenv, because an AppImage is mounted at a new path
//! each time and the virtualenv needs its Python to stay in place.
//! A manual Python/engine folder (settings) still works, for development.
//!
//! The engine prints progress lines on stderr ("[listenkey] ..."); they are
//! forwarded to the UI as `engine-progress` events.

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::VecDeque;
use std::fs::OpenOptions;
use std::io::{BufRead, BufReader, Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::mpsc;
use tauri::{AppHandle, Emitter, Manager};

/// Manual engine (settings). Empty = use the engine bundled with the app.
#[derive(Deserialize, Default)]
pub struct EngineConfig {
    #[serde(default)]
    pub python: Option<PathBuf>,
    #[serde(default)]
    pub engine_dir: Option<PathBuf>,
}

/// What actually runs: interpreter, engine folder and extra PATH entry (bundled ffmpeg).
struct Resolved {
    python: PathBuf,
    engine_dir: PathBuf,
    path_prefix: Option<PathBuf>,
}

/// Files of the bundled engine (present in the Windows installer and the Linux packages).
struct Bundled {
    base_python: PathBuf,
    /// Linux: archive with Python and ffmpeg, unpacked into `base` by setup
    archive: Option<PathBuf>,
    base: PathBuf,
    engine_dir: PathBuf,
    ffmpeg_dir: PathBuf,
    venv: PathBuf,
}

const REQUIREMENTS: &str = if cfg!(target_os = "linux") { "requirements-linux.txt" } else { "requirements.txt" };

impl Bundled {
    fn find(app: &AppHandle) -> Option<Self> {
        let res = app.path().resource_dir().ok()?;
        let motor = app.path().app_local_data_dir().ok()?.join("motor");
        let (archive, base) = if cfg!(target_os = "linux") {
            (Some(res.join("motor-linux.tar.gz")), motor.join("base"))
        } else {
            (None, res.clone())
        };
        let base_python = base.join("python").join(if cfg!(windows) { "python.exe" } else { "bin/python3" });
        if !archive.as_ref().unwrap_or(&base_python).exists() {
            return None;
        }
        Some(Self {
            base_python,
            archive,
            engine_dir: res.join("engine"),
            ffmpeg_dir: base.join("ffmpeg").join(if cfg!(windows) { "" } else { "bin" }),
            base,
            venv: motor.join("venv"),
        })
    }
    fn python(&self) -> PathBuf {
        if cfg!(windows) { self.venv.join("Scripts").join("python.exe") } else { self.venv.join("bin").join("python") }
    }
    fn marker(&self) -> PathBuf {
        self.venv.join("listenkey-setup.txt")
    }
    /// Windows: the virtualenv remembers the folder of the app's Python. When the app is
    /// reinstalled in another folder, point it to the new one, keeping the libraries.
    fn relocate_venv(&self) -> Result<(), String> {
        let cfg = self.venv.join("pyvenv.cfg");
        let Ok(text) = std::fs::read_to_string(&cfg) else { return Ok(()) };
        match relocated_cfg(&text, &self.base_python) {
            Some(new) => std::fs::write(&cfg, new).map_err(|e| e.to_string()),
            None => Ok(()),
        }
    }
    /// Linux: unpack Python and ffmpeg (into a temporary name first, so a half-done
    /// extraction is never taken for a good one).
    fn unpack_base(&self) -> Result<(), String> {
        let Some(archive) = &self.archive else { return Ok(()) };
        if self.base_python.exists() {
            return Ok(());
        }
        let tmp = self.base.with_extension("partial");
        let _ = std::fs::remove_dir_all(&tmp);
        let _ = std::fs::remove_dir_all(&self.base);
        std::fs::create_dir_all(&tmp).map_err(|e| e.to_string())?;
        let out = Command::new("tar")
            .arg("-xzf").arg(archive).arg("-C").arg(&tmp)
            .output()
            .map_err(|e| format!("não consegui descompactar o motor: {e}"))?;
        if !out.status.success() {
            return Err(format!("não consegui descompactar o motor: {}", String::from_utf8_lossy(&out.stderr).trim()));
        }
        std::fs::rename(&tmp, &self.base).map_err(|e| e.to_string())
    }
    /// Fingerprint of what setup installs: changes when the app brings new requirements.
    fn wanted(&self) -> String {
        let req = std::fs::read(self.engine_dir.join("requirements.txt")).unwrap_or_default();
        let mut h = Sha256::new();
        h.update(&req);
        if cfg!(target_os = "linux") {
            h.update(std::fs::read(self.engine_dir.join(REQUIREMENTS)).unwrap_or_default());
        }
        h.update(b"--no-deps; prefetch v1");
        hex::encode(&h.finalize()[..12])
    }
    fn ready(&self) -> bool {
        self.python().exists()
            && std::fs::read_to_string(self.marker()).map(|m| m.trim() == self.wanted()).unwrap_or(false)
    }
}

/// New contents for a pyvenv.cfg whose Python is gone; None when it is still there.
fn relocated_cfg(text: &str, python: &Path) -> Option<String> {
    let value = |key: &str| {
        text.lines().filter_map(|l| l.split_once('=')).find(|(k, _)| k.trim() == key).map(|(_, v)| v.trim())
    };
    if Path::new(value("home")?).join(python.file_name()?).exists() {
        return None;
    }
    // Python does not accept the "\\\\?\\" form of Windows paths here
    let clean = |p: &Path| p.to_string_lossy().trim_start_matches(r"\\?\").to_string();
    let lines = text.lines().map(|l| match l.split_once('=').map(|(k, _)| k.trim()) {
        Some("home") => format!("home = {}\n", clean(python.parent().unwrap_or(python))),
        Some("executable") => format!("executable = {}\n", clean(python)),
        _ => format!("{l}\n"),
    });
    Some(lines.collect())
}

#[derive(Serialize)]
pub struct EngineStatus {
    /// the app carries its own engine (Windows installer, Linux packages)
    bundled: bool,
    /// the bundled engine is installed and up to date
    ready: bool,
    /// installed once, but this app version needs an update of the libraries
    needs_update: bool,
}

pub fn status(app: &AppHandle) -> EngineStatus {
    match Bundled::find(app) {
        Some(b) => EngineStatus { bundled: true, ready: b.ready(), needs_update: b.python().exists() && !b.ready() },
        None => EngineStatus { bundled: false, ready: false, needs_update: false },
    }
}

fn resolve(app: &AppHandle, cfg: &EngineConfig) -> Result<Resolved, String> {
    let manual = |p: &Option<PathBuf>| p.as_ref().filter(|p| !p.as_os_str().is_empty()).cloned();
    if let (Some(python), Some(engine_dir)) = (manual(&cfg.python), manual(&cfg.engine_dir)) {
        return Ok(Resolved { python, engine_dir, path_prefix: None });
    }
    let b = Bundled::find(app)
        .ok_or("configure o motor na engrenagem (Python do motor e Pasta do motor)")?;
    if !b.ready() {
        return Err("MOTOR_NAO_PREPARADO".into());
    }
    b.relocate_venv()?;
    Ok(Resolved { python: b.python(), engine_dir: b.engine_dir.clone(), path_prefix: Some(b.ffmpeg_dir.clone()) })
}

/// Runs a program, forwarding its output to the UI and to `log`.
/// `chatty`: also show ordinary output lines (pip) as the detail line.
fn run_program(
    app: &AppHandle,
    program: &Path,
    args: &[String],
    cwd: &Path,
    path_prefix: Option<&Path>,
    log: &Path,
    chatty: bool,
    on_line: &mut dyn FnMut(&str),
) -> Result<(), String> {
    let mut cmd = Command::new(program);
    cmd.args(args)
        .current_dir(cwd)
        // Windows pipes default to cp1252: force UTF-8 so accents never break the reader
        .env("PYTHONUTF8", "1")
        .env("PYTHONIOENCODING", "utf-8")
        .env("PYTHONUNBUFFERED", "1")
        .env("HF_HUB_DISABLE_SYMLINKS_WARNING", "1")
        .env("PIP_DISABLE_PIP_VERSION_CHECK", "1")
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    if let Some(dir) = path_prefix {
        let old = std::env::var_os("PATH").unwrap_or_default();
        let mut paths = vec![dir.to_path_buf()];
        paths.extend(std::env::split_paths(&old));
        if let Ok(joined) = std::env::join_paths(paths) {
            cmd.env("PATH", joined);
        }
    }
    #[cfg(target_os = "linux")]
    {
        // an AppImage points these at its own libraries, which break the engine's Python
        for var in ["LD_LIBRARY_PATH", "PYTHONHOME", "PYTHONPATH"] {
            cmd.env_remove(var);
        }
        cmd.env("PYTHONNOUSERSITE", "1");
        // /tmp is usually kept in memory; the separated tracks are big, so use the disk
        if let Ok(data) = app.path().app_local_data_dir() {
            let tmp = data.join("motor").join("tmp");
            if std::fs::create_dir_all(&tmp).is_ok() {
                cmd.env("TMPDIR", tmp);
            }
        }
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    let mut child = cmd
        .spawn()
        .map_err(|e| format!("não consegui iniciar {}: {e}", program.display()))?;

    // both streams feed one channel; '\r' also ends a line (progress bars redraw with it)
    let (tx, rx) = mpsc::channel::<(String, bool)>();
    let mut readers = Vec::new();
    for stream in [child.stdout.take().map(|s| Box::new(s) as Box<dyn Read + Send>),
                   child.stderr.take().map(|s| Box::new(s) as Box<dyn Read + Send>)].into_iter().flatten() {
        let tx = tx.clone();
        readers.push(std::thread::spawn(move || {
            let mut reader = BufReader::new(stream);
            let mut buf = Vec::new();
            loop {
                buf.clear();
                // read up to '\n'; split the chunk on '\r' too
                match reader.read_until(b'\n', &mut buf) {
                    Ok(0) | Err(_) => break,
                    Ok(_) => {
                        // drop the line ending first: on Windows it is "\r\n", and that '\r' must
                        // not count as a redraw (the line would never reach the log)
                        let text = String::from_utf8_lossy(&buf);
                        let text = text.trim_end_matches(['\r', '\n']);
                        let parts: Vec<&str> = text.split('\r').collect();
                        let last = parts.len() - 1;
                        for (i, p) in parts.iter().enumerate() {
                            let _ = tx.send((p.trim().to_string(), i == last));
                        }
                    }
                }
            }
        }));
    }
    drop(tx);
    let mut log_file = OpenOptions::new().create(true).append(true).open(log).ok();
    let mut tail: VecDeque<String> = VecDeque::new();
    for (line, complete) in rx {
        on_line(&line);
        handle_line(app, &line, complete, chatty, &mut log_file, &mut tail);
    }
    for r in readers {
        let _ = r.join();
    }
    let status = child.wait().map_err(|e| e.to_string())?;
    if status.success() {
        return Ok(());
    }
    let reason = tail
        .iter()
        .rev()
        .find(|l| l.contains("Error") || l.contains("ERROR") || l.contains("rror:"))
        .or(tail.back())
        .cloned()
        .unwrap_or_else(|| format!("código de saída {:?}", status.code()));
    Err(format!("o motor falhou: {reason}\n(detalhes em {})", log.display()))
}

fn run(app: &AppHandle, r: &Resolved, args: &[String], log: &Path) -> Result<(), String> {
    run_program(app, &r.python, args, &r.engine_dir, r.path_prefix.as_deref(), log, false, &mut |_| {})
}

fn handle_line(
    app: &AppHandle,
    line: &str,
    complete: bool,
    chatty: bool,
    log_file: &mut Option<std::fs::File>,
    tail: &mut VecDeque<String>,
) {
    if line.is_empty() {
        return;
    }
    if let Some(msg) = line.strip_prefix("[listenkey] ") {
        let _ = app.emit("engine-progress", msg);
    } else if let Some(p) = tqdm_percent(line) {
        let _ = app.emit("engine-progress", format!("@pct {p}"));
        return; // progress bar redraws: not worth logging each one
    } else {
        if chatty && complete {
            let _ = app.emit("engine-progress", line);
        }
        tail.push_back(line.to_string());
        if tail.len() > 6 {
            tail.pop_front();
        }
    }
    if complete {
        if let Some(f) = log_file.as_mut() {
            let _ = writeln!(f, "{line}");
        }
    }
}

/// "45%|████      | 12.3/27.0 [...]" -> 45
fn tqdm_percent(line: &str) -> Option<u32> {
    let idx = line.find("%|")?;
    let digits: String = line[..idx].chars().rev().take_while(|c| c.is_ascii_digit()).collect();
    digits.chars().rev().collect::<String>().parse().ok()
}

/// Analyse a file or link into `out_dir`, then pack it as `out_lkey`.
pub fn analyze_to_lkey(
    app: &AppHandle,
    cfg: &EngineConfig,
    source: String,
    out_dir: PathBuf,
    out_lkey: PathBuf,
    separate: bool,
    tracks: Option<Vec<String>>,
    solo: Option<String>,
    title: Option<String>,
) -> Result<(), String> {
    let mut args = vec![
        "-m".into(),
        "listenkey_engine.analyze".into(),
        source,
        out_dir.to_string_lossy().into_owned(),
    ];
    if separate {
        args.push("--separate".into());
    }
    if let Some(t) = tracks.filter(|t| !t.is_empty()) {
        args.push("--tracks".into());
        args.push(t.join(","));
    }
    if let Some(s) = solo {
        args.push("--solo".into());
        args.push(s);
    }
    let cfg = resolve(app, cfg)?;
    let cfg = &cfg;
    std::fs::create_dir_all(&out_dir).map_err(|e| e.to_string())?;
    let log = out_dir.join("motor.log");
    let _ = std::fs::write(&log, format!("fonte: {}\n", args[2]));
    run(app, cfg, &args, &log)?;
    let mut pack = vec![
        "-m".into(),
        "listenkey_engine.lkey".into(),
        "pack".into(),
        out_dir.to_string_lossy().into_owned(),
        out_lkey.to_string_lossy().into_owned(),
    ];
    if let Some(t) = title {
        pack.extend(["--title".into(), t]);
    }
    let _ = app.emit("engine-progress", "@etapa-final");
    run(app, cfg, &pack, &log)?;
    let _ = app.emit("engine-progress", "@fim");
    Ok(())
}

/// First run (or after an app update with new requirements): create the engine's
/// virtualenv, install its libraries and download the models. Several minutes, once.
pub fn setup(app: &AppHandle) -> Result<(), String> {
    let b = Bundled::find(app).ok_or("este app não traz o motor embutido")?;
    std::fs::create_dir_all(&b.venv).map_err(|e| e.to_string())?;
    let log = b.venv.parent().unwrap().join("instalacao.log");
    let _ = std::fs::write(&log, "preparando o motor\n");
    let emit = |m: &str| {
        let _ = app.emit("engine-progress", m);
    };
    emit("@etapas Criando o ambiente Python:3|Baixando e instalando as bibliotecas (1-2 GB):82|Baixando os modelos de IA:15");
    let s = |v: &[&str]| v.iter().map(|x| x.to_string()).collect::<Vec<String>>();

    emit("@etapa 1");
    b.unpack_base()?;
    b.relocate_venv()?;
    if !b.python().exists() {
        let venv = b.venv.to_string_lossy().into_owned();
        run_program(app, &b.base_python, &["-m".into(), "venv".into(), "--clear".into(), venv], &b.engine_dir, None, &log, true, &mut |_| {})?;
    }
    let py = b.python();
    run_program(app, &py, &s(&["-m", "pip", "install", "--upgrade", "pip"]), &b.engine_dir, None, &log, true, &mut |_| {})?;

    emit("@etapa 2");
    // pip shows no total, so the bar follows the packages seen (one per line of the list)
    let total = std::fs::read_to_string(b.engine_dir.join("requirements.txt"))
        .map(|t| t.lines().filter(|l| !l.is_empty() && !l.starts_with('#')).count() as u32)
        .unwrap_or(100)
        .max(1);
    let mut seen = 0u32;
    let mut count = |line: &str| {
        if line.starts_with("Collecting ") || line.starts_with("Requirement already satisfied") {
            seen += 1;
            let _ = app.emit("engine-progress", format!("@pct {}", (seen * 100 / total).min(97)));
        }
    };
    // --no-deps: the list is complete and leaves out what the engine does not use.
    // --only-binary: never compile on the user's PC, which usually has no C compiler.
    run_program(app, &py, &s(&["-m", "pip", "install", "--progress-bar", "off", "--timeout", "120", "--retries", "10",
                               "--no-deps", "--only-binary", ":all:", "-r", REQUIREMENTS]),
                &b.engine_dir, None, &log, true, &mut count)?;

    emit("@etapa 3");
    run_program(app, &py, &s(&["-m", "listenkey_engine.prefetch"]), &b.engine_dir,
                Some(&b.ffmpeg_dir), &log, false, &mut |_| {})?;
    std::fs::write(b.marker(), b.wanted()).map_err(|e| e.to_string())?;
    emit("@fim");
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn venv_follows_the_app_to_a_new_folder() {
        let dir = std::env::temp_dir().join("listenkey teste ção");
        std::fs::create_dir_all(&dir).unwrap();
        let python = dir.join("python.exe");
        std::fs::write(&python, "").unwrap();
        let old = "home = /pasta/antiga\nversion = 3.12.1\nexecutable = /pasta/antiga/python.exe\n";
        let new = relocated_cfg(old, &python).unwrap();
        assert_eq!(new, format!("home = {}\nversion = 3.12.1\nexecutable = {}\n", dir.display(), python.display()));
        assert_eq!(relocated_cfg(&new, &python), None);
    }
}
