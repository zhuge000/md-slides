//! 项目相关命令：读取、保存、资产目录授权、文件监听与导出写入。
use serde::Deserialize;
use tauri::{AppHandle, Manager, State};

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportedAsset {
    name: String,
    data: Vec<u8>,
}

/// 读取用户选择的 PPTX 文件（前端解析为 Markdown + layout）
#[tauri::command]
pub fn import_read_pptx(path: String) -> Result<Vec<u8>, String> {
    project_store::read_pptx_file(&path).map_err(|error| error.to_string())
}

/// 写入 PPTX 导入生成的 Markdown、layout.json 与资源目录
#[tauri::command]
pub fn import_write_project(
    markdown_path: String,
    markdown: String,
    layout: String,
    assets: Vec<ImportedAsset>,
) -> Result<(), String> {
    let asset_pairs: Vec<(String, Vec<u8>)> = assets
        .into_iter()
        .map(|asset| (asset.name, asset.data))
        .collect();
    project_store::write_imported_project(&markdown_path, &markdown, &layout, &asset_pairs)
        .map_err(|error| error.to_string())
}

use crate::services::project_store::{self, ProjectSnapshot};
use crate::services::watcher::{self, WatchState};

/// 连通性检查：验证前端到 Rust 的命令链路是否正常。
#[tauri::command]
pub fn ping() -> &'static str {
    "pong"
}

/// 打开单个 Markdown 文件，自动查找同名 `_layout.json` 与 `_assets/`
#[tauri::command]
pub fn project_read(path: String) -> Result<ProjectSnapshot, String> {
    project_store::read_project(&path).map_err(|error| error.to_string())
}

/// 列出目录下的子文件夹与 Markdown 文件，供应用内文件选择器使用
#[tauri::command]
pub fn project_list_dir(dir: Option<String>) -> Result<project_store::DirListing, String> {
    project_store::list_project_dir(dir.as_deref()).map_err(|error| error.to_string())
}

/// 原子保存 md，返回新的修改时间（毫秒）
#[tauri::command]
pub fn project_save_markdown(dir: String, file: String, content: String) -> Result<u64, String> {
    project_store::save_markdown(&dir, &file, &content).map_err(|error| error.to_string())
}

/// 原子保存 layout.json，返回新的修改时间（毫秒）
#[tauri::command]
pub fn project_save_layout(dir: String, file: String, content: String) -> Result<u64, String> {
    project_store::save_layout(&dir, &file, &content).map_err(|error| error.to_string())
}

/// 保存粘贴的图片到项目资源目录（不存在则自动创建），返回项目内相对路径
#[tauri::command]
pub fn asset_save_image(
    dir: String,
    assets_dir: String,
    data: Vec<u8>,
    ext: String,
) -> Result<String, String> {
    project_store::save_asset_image(&dir, &assets_dir, &data, &ext)
        .map_err(|error| error.to_string())
}

/// 将项目目录动态加入 asset 协议允许范围，供本地图片加载
#[tauri::command]
pub fn asset_allow_dir(app: AppHandle, dir: String) -> Result<(), String> {
    let root = project_store::canonical_dir(&dir).map_err(|error| error.to_string())?;
    app.asset_protocol_scope()
        .allow_directory(&root, true)
        .map_err(|error| error.to_string())
}

/// 将前端生成的二进制文件（如 PPTX）写入用户选择的位置
#[tauri::command]
pub fn export_write_file(path: String, bytes: Vec<u8>) -> Result<(), String> {
    project_store::write_binary_file(&path, &bytes).map_err(|error| error.to_string())
}

/// 列出资源目录中的图片文件（相对路径）
#[tauri::command]
pub fn assets_list(dir: String, assets_dir: String) -> Result<Vec<String>, String> {
    project_store::list_assets(&dir, &assets_dir).map_err(|error| error.to_string())
}

/// 清理资源目录中未被引用的图片，返回删除列表
#[tauri::command]
pub fn assets_clean_unused(
    dir: String,
    assets_dir: String,
    referenced: Vec<String>,
) -> Result<Vec<String>, String> {
    project_store::clean_unused_assets(&dir, &assets_dir, &referenced)
        .map_err(|error| error.to_string())
}

/// 把外部图片复制进资源目录并返回新相对路径
#[tauri::command]
pub fn asset_import_file(
    dir: String,
    assets_dir: String,
    source_path: String,
) -> Result<String, String> {
    project_store::import_asset_file(&dir, &assets_dir, &source_path)
        .map_err(|error| error.to_string())
}

/// 读取项目内图片资源并返回 data URL（导出 PPTX 时内嵌图片）
#[tauri::command]
pub fn project_read_asset_data_url(dir: String, relative: String) -> Result<String, String> {
    project_store::read_asset_data_url(&dir, &relative).map_err(|error| error.to_string())
}

/// 开始监听项目文件变化
#[tauri::command]
pub fn watch_start(
    app: AppHandle,
    state: State<'_, WatchState>,
    dir: String,
    files: Vec<String>,
) -> Result<(), String> {
    watcher::start_watch(app, &state, &dir, &files)
}

/// 停止监听项目文件变化
#[tauri::command]
pub fn watch_stop(state: State<'_, WatchState>) -> Result<(), String> {
    watcher::stop_watch(&state)
}
