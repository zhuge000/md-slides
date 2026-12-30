//! 项目目录读写与原子保存。
//! 只处理文件系统，不包含 Tauri 命令装配逻辑。
use std::fs;
use std::io::Write;
use std::path::{Component, Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::Serialize;
use thiserror::Error;

/// 允许写入项目资源目录的图片与视频扩展名
const ALLOWED_ASSET_EXTS: &[&str] = &[
    "png", "jpg", "jpeg", "webp", "gif", "bmp", "mp4", "m4v", "webm", "ogv", "ogg", "mov",
];

#[derive(Debug, Error)]
pub enum ProjectError {
    #[error("路径不存在或无法访问：{0}")]
    DirUnavailable(String),
    #[error("Markdown 文件不可用：{0}")]
    MarkdownNotFound(String),
    #[error("文件名不合法：{0}")]
    InvalidFileName(String),
    #[error("文件内容不合法：{0}")]
    InvalidContent(String),
    #[error("文件读写失败：{0}")]
    Io(String),
}

impl From<std::io::Error> for ProjectError {
    fn from(error: std::io::Error) -> Self {
        Self::Io(error.to_string())
    }
}

/// 打开单个 Markdown 文件后的上下文快照（dir 为 md 所在目录）
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectSnapshot {
    /// Markdown 文件所在目录的绝对路径
    pub dir: String,
    pub markdown_file: String,
    pub markdown_path: String,
    pub markdown: String,
    pub markdown_mtime_ms: u64,
    /// 同名伴随布局文件：`<stem>_layout.json`
    pub layout_file: String,
    pub layout: Option<String>,
    pub layout_mtime_ms: Option<u64>,
    /// 同名伴随资源目录：`<stem>_assets`
    pub assets_dir: String,
    pub assets_exists: bool,
}

/// 文件选择器里的目录项
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DirEntryInfo {
    pub name: String,
    pub path: String,
    pub is_dir: bool,
}

/// 目录列表结果
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DirListing {
    pub dir: String,
    pub parent: Option<String>,
    pub entries: Vec<DirEntryInfo>,
}

fn home_dir() -> Option<PathBuf> {
    #[cfg(windows)]
    {
        std::env::var_os("USERPROFILE")
            .or_else(|| std::env::var_os("HOME"))
            .map(PathBuf::from)
    }
    #[cfg(not(windows))]
    {
        std::env::var_os("HOME").map(PathBuf::from)
    }
}

/// 列出目录下的子文件夹与 Markdown 文件；dir 为空时返回用户主目录
pub fn list_project_dir(dir: Option<&str>) -> Result<DirListing, ProjectError> {
    let requested = dir.map(str::trim).filter(|value| !value.is_empty());
    let target = match requested {
        Some(path) => PathBuf::from(path),
        None => home_dir().ok_or_else(|| ProjectError::DirUnavailable("主目录".to_string()))?,
    };
    if !target.exists() {
        return Err(ProjectError::DirUnavailable(target.to_string_lossy().to_string()));
    }
    let canonical = fs::canonicalize(&target)?;
    // 传入的是文件（如上次打开的 md）时，列出它所在的目录
    let directory = if canonical.is_file() {
        canonical
            .parent()
            .ok_or_else(|| ProjectError::DirUnavailable(canonical.to_string_lossy().to_string()))?
            .to_path_buf()
    } else if canonical.is_dir() {
        canonical
    } else {
        return Err(ProjectError::DirUnavailable(target.to_string_lossy().to_string()));
    };

    let mut entries = Vec::new();
    for entry in fs::read_dir(&directory)? {
        let Ok(entry) = entry else { continue };
        let name = entry.file_name().to_string_lossy().to_string();
        if name.starts_with('.') {
            continue;
        }
        let path = entry.path();
        let Ok(metadata) = fs::metadata(&path) else { continue };
        let is_dir = metadata.is_dir();
        if !is_dir {
            let is_markdown = path
                .extension()
                .and_then(|ext| ext.to_str())
                .map(|ext| ext.eq_ignore_ascii_case("md") || ext.eq_ignore_ascii_case("markdown"))
                .unwrap_or(false);
            if !is_markdown {
                continue;
            }
        }
        entries.push(DirEntryInfo {
            name,
            path: path.to_string_lossy().to_string(),
            is_dir,
        });
    }
    entries.sort_by(|a, b| {
        b.is_dir
            .cmp(&a.is_dir)
            .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
    });

    Ok(DirListing {
        parent: directory
            .parent()
            .map(|path| path.to_string_lossy().to_string()),
        dir: directory.to_string_lossy().to_string(),
        entries,
    })
}

/// 校验并规范化用户选择的项目目录
pub fn canonical_dir(dir: &str) -> Result<PathBuf, ProjectError> {
    let path = fs::canonicalize(dir).map_err(|_| ProjectError::DirUnavailable(dir.to_string()))?;
    if !path.is_dir() {
        return Err(ProjectError::DirUnavailable(dir.to_string()));
    }
    Ok(path)
}

/// 校验项目内文件名：只允许单层普通文件名，禁止路径分隔符与 `..`
pub fn validate_file_name(file: &str) -> Result<PathBuf, ProjectError> {
    let path = Path::new(file);
    let mut components = path.components();
    match (components.next(), components.next()) {
        (Some(Component::Normal(name)), None) => Ok(PathBuf::from(name)),
        _ => Err(ProjectError::InvalidFileName(file.to_string())),
    }
}

/// 打开单个 Markdown 文件，并按同名规则自动查找伴随布局与资源目录：
/// `aa.md` → `aa_layout.json`、`aa_assets/`
pub fn read_project(file_path: &str) -> Result<ProjectSnapshot, ProjectError> {
    let path = fs::canonicalize(file_path)
        .map_err(|_| ProjectError::DirUnavailable(file_path.to_string()))?;
    if !path.is_file() {
        return Err(ProjectError::MarkdownNotFound(file_path.to_string()));
    }
    let is_markdown = path
        .extension()
        .and_then(|ext| ext.to_str())
        .map(|ext| ext.eq_ignore_ascii_case("md") || ext.eq_ignore_ascii_case("markdown"))
        .unwrap_or(false);
    if !is_markdown {
        return Err(ProjectError::InvalidContent(
            "请选择 Markdown 文件（.md / .markdown）".to_string(),
        ));
    }

    let root = path
        .parent()
        .ok_or_else(|| ProjectError::DirUnavailable(file_path.to_string()))?;
    let markdown_file = path
        .file_name()
        .and_then(|name| name.to_str())
        .ok_or_else(|| ProjectError::InvalidFileName(file_path.to_string()))?
        .to_string();
    let stem = path
        .file_stem()
        .and_then(|stem| stem.to_str())
        .unwrap_or(&markdown_file);
    let layout_file = format!("{stem}_layout.json");
    let assets_dir = format!("{stem}_assets");

    let markdown = fs::read_to_string(&path)?;
    let markdown_mtime_ms = mtime_ms(&path)?.unwrap_or(0);

    let layout_path = root.join(&layout_file);
    let layout = match fs::read_to_string(&layout_path) {
        Ok(text) => Some(text),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => None,
        Err(error) => return Err(ProjectError::Io(error.to_string())),
    };
    let layout_mtime_ms = if layout.is_some() {
        mtime_ms(&layout_path)?
    } else {
        None
    };

    Ok(ProjectSnapshot {
        dir: root.to_string_lossy().into_owned(),
        markdown_file,
        markdown_path: path.to_string_lossy().into_owned(),
        markdown,
        markdown_mtime_ms,
        layout_file,
        layout,
        layout_mtime_ms,
        assets_dir: assets_dir.clone(),
        assets_exists: root.join(&assets_dir).is_dir(),
    })
}

/// 原子写 md，返回写入后的修改时间
pub fn save_markdown(dir: &str, file: &str, content: &str) -> Result<u64, ProjectError> {
    let root = canonical_dir(dir)?;
    let name = validate_file_name(file)?;
    let path = root.join(name);
    atomic_write(&path, content.as_bytes())?;
    Ok(mtime_ms(&path)?.unwrap_or(0))
}

/// 原子写 layout.json（写入前校验 JSON 合法性），返回修改时间
pub fn save_layout(dir: &str, file: &str, content: &str) -> Result<u64, ProjectError> {
    if serde_json::from_str::<serde_json::Value>(content).is_err() {
        return Err(ProjectError::InvalidContent(
            "layout.json 内容不是合法 JSON".to_string(),
        ));
    }
    let root = canonical_dir(dir)?;
    let name = validate_file_name(file)?;
    let path = root.join(name);
    atomic_write(&path, content.as_bytes())?;
    Ok(mtime_ms(&path)?.unwrap_or(0))
}

/// 保存粘贴的图片到同名资源目录（不存在则创建），返回项目内相对路径
pub fn save_asset_image(
    dir: &str,
    assets_dir: &str,
    bytes: &[u8],
    ext: &str,
) -> Result<String, ProjectError> {
    if bytes.is_empty() {
        return Err(ProjectError::InvalidContent("资源内容为空".to_string()));
    }
    let root = canonical_dir(dir)?;
    let assets_name = validate_file_name(assets_dir)?;
    let ext = ext.to_ascii_lowercase();
    if !ALLOWED_ASSET_EXTS.contains(&ext.as_str()) {
        return Err(ProjectError::InvalidContent(format!(
            "不支持的资源格式：{ext}"
        )));
    }

    let assets_path = root.join(&assets_name);
    fs::create_dir_all(&assets_path)?;
    let resolved_assets = fs::canonicalize(&assets_path)?;
    if !resolved_assets.starts_with(&root) || !resolved_assets.is_dir() {
        return Err(ProjectError::InvalidFileName(assets_dir.to_string()));
    }

    let millis = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_millis())
        .unwrap_or(0);
    let mut file_name = format!("pasted_{millis}.{ext}");
    let mut counter = 1;
    while resolved_assets.join(&file_name).exists() {
        file_name = format!("pasted_{millis}_{counter}.{ext}");
        counter += 1;
    }
    atomic_write(&resolved_assets.join(&file_name), bytes)?;
    Ok(format!(
        "{}/{}",
        assets_name.to_string_lossy(),
        file_name
    ))
}

/// 校验资源目录名并返回项目根目录与资源目录路径
fn resolve_assets_dir(dir: &str, assets_dir: &str) -> Result<(PathBuf, PathBuf), ProjectError> {
    let root = canonical_dir(dir)?;
    let name = validate_file_name(assets_dir)?;
    let assets_path = root.join(name);
    Ok((root, assets_path))
}

/// 列出资源目录下的文件（返回 `assetsDir/file` 形式的相对路径）
pub fn list_assets(dir: &str, assets_dir: &str) -> Result<Vec<String>, ProjectError> {
    let (root, assets_path) = resolve_assets_dir(dir, assets_dir)?;
    if !assets_path.exists() {
        return Ok(Vec::new());
    }
    let resolved = fs::canonicalize(&assets_path)?;
    if !resolved.starts_with(&root) || !resolved.is_dir() {
        return Err(ProjectError::InvalidFileName(assets_dir.to_string()));
    }
    let dir_name = assets_dir.replace('\\', "/");
    let mut items = Vec::new();
    for entry in fs::read_dir(&resolved)? {
        let Ok(entry) = entry else { continue };
        let file_name = entry.file_name().to_string_lossy().to_string();
        if file_name.starts_with('.') {
            continue;
        }
        let Ok(meta) = fs::metadata(entry.path()) else { continue };
        if !meta.is_file() {
            continue;
        }
        items.push(format!("{dir_name}/{file_name}"));
    }
    items.sort();
    Ok(items)
}

/// 清理资源目录中未被引用的文件，返回被删除的相对路径列表
pub fn clean_unused_assets(
    dir: &str,
    assets_dir: &str,
    referenced: &[String],
) -> Result<Vec<String>, ProjectError> {
    let (root, assets_path) = resolve_assets_dir(dir, assets_dir)?;
    if !assets_path.exists() {
        return Ok(Vec::new());
    }
    let resolved = fs::canonicalize(&assets_path)?;
    if !resolved.starts_with(&root) || !resolved.is_dir() {
        return Err(ProjectError::InvalidFileName(assets_dir.to_string()));
    }
    let keep: std::collections::HashSet<String> = referenced
        .iter()
        .map(|item| item.replace('\\', "/").trim_start_matches("./").to_string())
        .collect();
    let dir_name = assets_dir.replace('\\', "/");
    let mut deleted = Vec::new();
    for entry in fs::read_dir(&resolved)? {
        let Ok(entry) = entry else { continue };
        let file_name = entry.file_name().to_string_lossy().to_string();
        if file_name.starts_with('.') {
            continue;
        }
        let Ok(meta) = fs::metadata(entry.path()) else { continue };
        if !meta.is_file() {
            continue;
        }
        let relative = format!("{dir_name}/{file_name}");
        if keep.contains(&relative) {
            continue;
        }
        fs::remove_file(entry.path())?;
        deleted.push(relative);
    }
    deleted.sort();
    Ok(deleted)
}

/// 把外部图片复制进项目资源目录，返回新的项目相对路径（用于缺失图片重新链接）
pub fn import_asset_file(
    dir: &str,
    assets_dir: &str,
    source_path: &str,
) -> Result<String, ProjectError> {
    let (root, assets_path) = resolve_assets_dir(dir, assets_dir)?;
    let source = fs::canonicalize(source_path)
        .map_err(|_| ProjectError::DirUnavailable(source_path.to_string()))?;
    if !source.is_file() {
        return Err(ProjectError::InvalidContent("请选择图片或视频文件".to_string()));
    }
    let ext = source
        .extension()
        .and_then(|ext| ext.to_str())
        .map(|ext| ext.to_ascii_lowercase())
        .unwrap_or_default();
    if !ALLOWED_ASSET_EXTS.contains(&ext.as_str()) {
        return Err(ProjectError::InvalidContent(format!(
            "不支持的资源格式：{ext}"
        )));
    }
    fs::create_dir_all(&assets_path)?;
    let resolved_assets = fs::canonicalize(&assets_path)?;
    if !resolved_assets.starts_with(&root) || !resolved_assets.is_dir() {
        return Err(ProjectError::InvalidFileName(assets_dir.to_string()));
    }
    let raw_stem = source
        .file_stem()
        .and_then(|stem| stem.to_str())
        .unwrap_or("image");
    let safe_stem: String = raw_stem
        .chars()
        .map(|ch| {
            if ch.is_alphanumeric() || ch == '-' || ch == '_' || ch == '.' {
                ch
            } else {
                '_'
            }
        })
        .collect();
    let stem = if safe_stem.is_empty() {
        "image".to_string()
    } else {
        safe_stem
    };
    let mut file_name = format!("{stem}.{ext}");
    let mut counter = 1;
    while resolved_assets.join(&file_name).exists() {
        file_name = format!("{stem}_{counter}.{ext}");
        counter += 1;
    }
    let bytes = fs::read(&source)?;
    atomic_write(&resolved_assets.join(&file_name), &bytes)?;
    Ok(format!(
        "{}/{}",
        assets_dir.replace('\\', "/"),
        file_name
    ))
}

/// 将前端生成的导出文件写入用户指定位置（路径来自系统保存对话框）
pub fn write_binary_file(path: &str, bytes: &[u8]) -> Result<(), ProjectError> {
    let target = Path::new(path);
    let file_name = target
        .file_name()
        .and_then(|name| name.to_str())
        .ok_or_else(|| ProjectError::InvalidFileName(path.to_string()))?;
    validate_file_name(file_name)?;

    let parent = target
        .parent()
        .filter(|parent| parent.is_dir())
        .ok_or_else(|| ProjectError::DirUnavailable(path.to_string()))?;
    let resolved = parent.join(file_name);
    atomic_write(&resolved, bytes)
}

/// 读取用户选择的 PPTX 文件字节（用于前端解析导入）
pub fn read_pptx_file(path: &str) -> Result<Vec<u8>, ProjectError> {
    let resolved = fs::canonicalize(path)
        .map_err(|_| ProjectError::DirUnavailable(path.to_string()))?;
    let supported = resolved
        .extension()
        .and_then(|ext| ext.to_str())
        .map(|ext| {
            ["pptx", "docx", "pdf"]
                .iter()
                .any(|item| ext.eq_ignore_ascii_case(item))
        })
        .unwrap_or(false);
    if !supported || !resolved.is_file() {
        return Err(ProjectError::InvalidContent(
            "请选择 PPTX / DOCX / PDF 文件".to_string(),
        ));
    }
    Ok(fs::read(&resolved)?)
}

/// 写入导入生成的 Markdown、同名 layout.json 与资源目录。
/// markdown_path 来自系统保存对话框；资源目录为 `<stem>_assets/`。
pub fn write_imported_project(
    markdown_path: &str,
    markdown: &str,
    layout: &str,
    assets: &[(String, Vec<u8>)],
) -> Result<(), ProjectError> {
    let target = Path::new(markdown_path);
    let file_name = target
        .file_name()
        .and_then(|name| name.to_str())
        .ok_or_else(|| ProjectError::InvalidFileName(markdown_path.to_string()))?;
    validate_file_name(file_name)?;
    let is_md = target
        .extension()
        .and_then(|ext| ext.to_str())
        .map(|ext| ext.eq_ignore_ascii_case("md") || ext.eq_ignore_ascii_case("markdown"))
        .unwrap_or(false);
    if !is_md {
        return Err(ProjectError::InvalidContent(
            "导入目标必须是 Markdown 文件（.md）".to_string(),
        ));
    }
    if serde_json::from_str::<serde_json::Value>(layout).is_err() {
        return Err(ProjectError::InvalidContent(
            "导入生成的 layout.json 不是合法 JSON".to_string(),
        ));
    }
    let parent = target
        .parent()
        .filter(|dir| dir.is_dir())
        .ok_or_else(|| ProjectError::DirUnavailable(markdown_path.to_string()))?;
    let root = fs::canonicalize(parent)?;
    let md_path = root.join(validate_file_name(file_name)?);
    let stem = Path::new(file_name)
        .file_stem()
        .and_then(|value| value.to_str())
        .ok_or_else(|| ProjectError::InvalidFileName(markdown_path.to_string()))?;
    let layout_path = root.join(format!("{stem}_layout.json"));

    atomic_write(&md_path, markdown.as_bytes())?;
    atomic_write(&layout_path, layout.as_bytes())?;

    if !assets.is_empty() {
        let assets_dir = format!("{stem}_assets");
        let assets_path = root.join(&assets_dir);
        fs::create_dir_all(&assets_path)?;
        let resolved_assets = fs::canonicalize(&assets_path)?;
        if !resolved_assets.starts_with(&root) || !resolved_assets.is_dir() {
            return Err(ProjectError::InvalidFileName(assets_dir));
        }
        for (name, bytes) in assets {
            let safe_name = validate_file_name(name)?;
            atomic_write(&resolved_assets.join(safe_name), bytes)?;
        }
    }
    Ok(())
}

/// 读取文件修改时间（毫秒时间戳），文件不存在返回 None
pub fn mtime_ms(path: &Path) -> Result<Option<u64>, ProjectError> {
    match fs::metadata(path) {
        Ok(meta) => {
            let modified = meta.modified().unwrap_or(SystemTime::UNIX_EPOCH);
            let ms = modified
                .duration_since(UNIX_EPOCH)
                .map(|duration| duration.as_millis() as u64)
                .unwrap_or(0);
            Ok(Some(ms))
        }
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(error) => Err(ProjectError::Io(error.to_string())),
    }
}

/// 供文件监听复用的项目文件路径解析
pub fn project_file_path(dir: &str, file: &str) -> Result<PathBuf, ProjectError> {
    let root = canonical_dir(dir)?;
    let name = validate_file_name(file)?;
    Ok(root.join(name))
}

/// 读取项目内资源图片并返回 data URL（供 PPTX 导出内嵌图片使用）
pub fn read_asset_data_url(dir: &str, relative: &str) -> Result<String, ProjectError> {
    let root = canonical_dir(dir)?;
    let rel = Path::new(relative);
    if rel.is_absolute()
        || rel.components().any(|component| {
            !matches!(component, Component::Normal(_) | Component::CurDir)
        })
    {
        return Err(ProjectError::InvalidFileName(relative.to_string()));
    }
    let joined = root.join(rel);
    let resolved = fs::canonicalize(&joined)
        .map_err(|_| ProjectError::InvalidFileName(relative.to_string()))?;
    if !resolved.starts_with(&root) || !resolved.is_file() {
        return Err(ProjectError::InvalidFileName(relative.to_string()));
    }
    let bytes = fs::read(&resolved)?;
    let mime = mime_for_extension(&resolved);
    Ok(format!(
        "data:{mime};base64,{}",
        base64_encode(&bytes)
    ))
}

fn mime_for_extension(path: &Path) -> &'static str {
    let ext = path
        .extension()
        .and_then(|ext| ext.to_str())
        .map(|ext| ext.to_ascii_lowercase())
        .unwrap_or_default();
    match ext.as_str() {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "svg" => "image/svg+xml",
        "bmp" => "image/bmp",
        "ico" => "image/x-icon",
        "mp4" | "m4v" => "video/mp4",
        "webm" => "video/webm",
        "ogg" | "ogv" => "video/ogg",
        "mov" => "video/quicktime",
        "mp3" => "audio/mpeg",
        "wav" => "audio/wav",
        _ => "application/octet-stream",
    }
}

/// 标准 Base64 编码，避免为单一用途引入额外依赖
fn base64_encode(bytes: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut output = String::with_capacity((bytes.len() + 2) / 3 * 4);
    for chunk in bytes.chunks(3) {
        let b0 = chunk[0] as u32;
        let b1 = *chunk.get(1).unwrap_or(&0) as u32;
        let b2 = *chunk.get(2).unwrap_or(&0) as u32;
        let triple = (b0 << 16) | (b1 << 8) | b2;
        output.push(TABLE[((triple >> 18) & 0x3f) as usize] as char);
        output.push(TABLE[((triple >> 12) & 0x3f) as usize] as char);
        if chunk.len() > 1 {
            output.push(TABLE[((triple >> 6) & 0x3f) as usize] as char);
        } else {
            output.push('=');
        }
        if chunk.len() > 2 {
            output.push(TABLE[(triple & 0x3f) as usize] as char);
        } else {
            output.push('=');
        }
    }
    output
}

/// 临时文件 + rename 的原子写；Windows 下 rename 前先移除目标文件
fn atomic_write(path: &Path, bytes: &[u8]) -> Result<(), ProjectError> {
    let parent = path
        .parent()
        .ok_or_else(|| ProjectError::Io(format!("无效路径：{}", path.display())))?;
    let file_name = path
        .file_name()
        .and_then(|name| name.to_str())
        .ok_or_else(|| ProjectError::Io(format!("无效路径：{}", path.display())))?;
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_nanos())
        .unwrap_or(0);
    let temp_path = parent.join(format!(
        ".{file_name}.{}.{nanos}.tmp",
        std::process::id()
    ));

    let write_result = (|| -> std::io::Result<()> {
        let mut file = fs::File::create(&temp_path)?;
        file.write_all(bytes)?;
        file.sync_all()?;
        Ok(())
    })();
    if let Err(error) = write_result {
        let _ = fs::remove_file(&temp_path);
        return Err(ProjectError::Io(error.to_string()));
    }

    if cfg!(windows) && path.exists() {
        fs::remove_file(path)?;
    }
    if let Err(error) = fs::rename(&temp_path, path) {
        let _ = fs::remove_file(&temp_path);
        return Err(ProjectError::Io(error.to_string()));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "md-slides-test-{name}-{}-{}",
            std::process::id(),
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn opens_single_markdown_and_saves_atomically() {
        let dir = temp_dir("basic");
        let md_path = dir.join("demo.md");
        fs::write(&md_path, "# 标题\n").unwrap();
        fs::write(dir.join("demo_layout.json"), r#"{"version":1}"#).unwrap();

        let snapshot = read_project(md_path.to_string_lossy().as_ref()).unwrap();
        assert_eq!(snapshot.dir, fs::canonicalize(&dir).unwrap().to_string_lossy());
        assert_eq!(snapshot.markdown_file, "demo.md");
        assert_eq!(snapshot.layout_file, "demo_layout.json");
        assert_eq!(snapshot.assets_dir, "demo_assets");
        assert!(!snapshot.assets_exists);
        assert_eq!(snapshot.markdown, "# 标题\n");
        assert!(snapshot.layout.is_some());

        save_markdown(&snapshot.dir, "demo.md", "# 新标题\n").unwrap();
        let updated = read_project(md_path.to_string_lossy().as_ref()).unwrap();
        assert_eq!(updated.markdown, "# 新标题\n");

        // 确保没有遗留临时文件
        let leftovers: Vec<_> = fs::read_dir(&dir)
            .unwrap()
            .filter_map(|entry| entry.ok())
            .filter(|entry| entry.file_name().to_string_lossy().ends_with(".tmp"))
            .collect();
        assert!(leftovers.is_empty());
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn rejects_illegal_names_and_bad_layout_json() {
        let dir = temp_dir("guard");
        fs::write(dir.join("deck.md"), "# 标题\n").unwrap();
        let root = dir.to_string_lossy().to_string();

        assert!(save_markdown(&root, "../evil.md", "x").is_err());
        assert!(save_layout(&root, "deck_layout.json", "not json").is_err());
        assert!(save_layout(&root, "deck_layout.json", "{\"version\":1}").is_ok());
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn encodes_assets_as_data_urls() {
        let dir = temp_dir("asset");
        fs::write(dir.join("pic.png"), b"fake-png").unwrap();
        let root = dir.to_string_lossy().to_string();

        let url = read_asset_data_url(&root, "pic.png").unwrap();
        assert!(url.starts_with("data:image/png;base64,"));
        assert!(read_asset_data_url(&root, "../evil.png").is_err());

        // 验证 Base64 填充规则
        assert_eq!(base64_encode(b"Man"), "TWFu");
        assert_eq!(base64_encode(b"Ma"), "TWE=");
        assert_eq!(base64_encode(b"M"), "TQ==");
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn saves_pasted_image_and_creates_assets_dir() {
        let dir = temp_dir("paste");
        let root = dir.to_string_lossy().to_string();
        fs::write(dir.join("aa.md"), "# A").unwrap();

        let relative = save_asset_image(&root, "aa_assets", b"fake-png", "png").unwrap();
        assert!(relative.starts_with("aa_assets/pasted_"));
        assert!(relative.ends_with(".png"));
        assert_eq!(
            fs::read(dir.join(&relative)).unwrap(),
            b"fake-png".to_vec()
        );
        assert!(read_asset_data_url(&root, &relative).is_ok());

        // 连续保存不能互相覆盖
        let second = save_asset_image(&root, "aa_assets", b"fake-png-2", "png").unwrap();
        assert_ne!(relative, second);

        assert!(save_asset_image(&root, "../evil", b"x", "png").is_err());
        assert!(save_asset_image(&root, "aa_assets", b"x", "exe").is_err());

        // 视频同样保存到资源目录，并返回 video/mp4 data URL
        let video = save_asset_image(&root, "aa_assets", b"fake-mp4", "mp4").unwrap();
        assert!(video.ends_with(".mp4"));
        assert_eq!(fs::read(dir.join(&video)).unwrap(), b"fake-mp4".to_vec());
        assert!(read_asset_data_url(&root, &video)
            .unwrap()
            .starts_with("data:video/mp4;base64,"));

        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn derives_companions_from_markdown_name() {
        let dir = temp_dir("companion");
        let md_path = dir.join("aa.md");
        fs::write(&md_path, "# A").unwrap();
        fs::create_dir_all(dir.join("aa_assets")).unwrap();

        let snapshot = read_project(md_path.to_string_lossy().as_ref()).unwrap();
        assert_eq!(snapshot.layout_file, "aa_layout.json");
        assert_eq!(snapshot.assets_dir, "aa_assets");
        assert!(snapshot.assets_exists);
        assert!(snapshot.layout.is_none());

        // 非 md 文件应被拒绝
        let txt = dir.join("notes.txt");
        fs::write(&txt, "x").unwrap();
        assert!(read_project(txt.to_string_lossy().as_ref()).is_err());
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn lists_folders_and_markdown_files_and_accepts_file_path() {
        let dir = temp_dir("listdir");
        fs::create_dir_all(dir.join("sub")).unwrap();
        fs::write(dir.join("a.md"), "# A").unwrap();
        fs::write(dir.join("b.markdown"), "# B").unwrap();
        fs::write(dir.join("note.txt"), "x").unwrap();
        fs::write(dir.join(".hidden.md"), "# H").unwrap();

        let listing = list_project_dir(Some(dir.to_string_lossy().as_ref())).unwrap();
        assert_eq!(listing.dir, fs::canonicalize(&dir).unwrap().to_string_lossy());
        let names: Vec<&str> = listing.entries.iter().map(|entry| entry.name.as_str()).collect();
        assert_eq!(names, vec!["sub", "a.md", "b.markdown"]);
        assert!(listing.entries[0].is_dir);
        assert!(listing.parent.is_some());

        // 传入文件路径时列出其父目录
        let file_path = dir.join("a.md");
        let from_file = list_project_dir(Some(file_path.to_string_lossy().as_ref())).unwrap();
        assert_eq!(from_file.dir, listing.dir);

        assert!(list_project_dir(Some("/path/not/exists/anywhere")).is_err());
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn handles_unicode_directory_and_spaces_in_file_names() {
        let dir = temp_dir("中文 目录").join("演示 项目");
        fs::create_dir_all(&dir).unwrap();
        let root = dir.to_string_lossy().to_string();
        let md_name = "产品 介绍.md";

        save_markdown(&root, md_name, "# 中文标题\n").unwrap();
        save_markdown(&root, md_name, "# 修改后\n").unwrap();
        let md_path = dir.join(md_name);
        let snapshot = read_project(md_path.to_string_lossy().as_ref()).unwrap();
        assert_eq!(snapshot.markdown, "# 修改后\n");
        assert_eq!(snapshot.layout_file, "产品 介绍_layout.json");
        assert_eq!(snapshot.assets_dir, "产品 介绍_assets");

        let relative = save_asset_image(&root, &snapshot.assets_dir, b"png-bytes", "png").unwrap();
        let url = read_asset_data_url(&root, &relative).unwrap();
        assert!(url.starts_with("data:image/png;base64,"));
        assert_eq!(url, "data:image/png;base64,cG5nLWJ5dGVz");

        fs::remove_dir_all(dir.parent().unwrap()).unwrap();
    }
}
