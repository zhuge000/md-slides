mod commands;
mod services;

use commands::project;
use services::locale;
use services::watcher::WatchState;
use services::webview_check;

pub fn run() {
    webview_check::ensure_webview();
    let mut builder = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .manage(WatchState::default())
        .invoke_handler(tauri::generate_handler![
            project::ping,
            project::project_read,
            project::project_list_dir,
            project::project_save_markdown,
            project::project_save_layout,
            project::asset_save_image,
            project::asset_allow_dir,
            project::project_read_asset_data_url,
            project::assets_list,
            project::assets_clean_unused,
            project::asset_import_file,
            project::export_write_file,
            project::watch_start,
            project::watch_stop,
            project::import_read_pptx,
            project::import_write_project,
        ]);
    if let Some(script) = locale::initialization_script() {
        builder = builder.append_invoke_initialization_script(script);
    }
    builder
        .run(tauri::generate_context!())
        .expect("启动 Tauri 应用失败");
}
