//! 项目文件监听：轮询修改时间并在变化时向前端推送事件。
//! 使用标准库轮询，避免额外引入平台相关监听依赖。
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::thread::{self, JoinHandle};
use std::time::Duration;

use serde::Serialize;
use tauri::{AppHandle, Emitter};

use super::project_store::{mtime_ms, project_file_path};

/// 事件名：与前端监听保持一致
pub const FILE_CHANGED_EVENT: &str = "project-file-changed";

const POLL_STEP: Duration = Duration::from_millis(100);
const POLL_STEPS_PER_ROUND: u32 = 10;

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct FileChangedPayload {
    file: String,
    mtime_ms: Option<u64>,
}

struct WatchHandle {
    stop: Arc<AtomicBool>,
    thread: Option<JoinHandle<()>>,
}

/// 由 Tauri 托管的监听状态
#[derive(Default)]
pub struct WatchState {
    inner: Mutex<Option<WatchHandle>>,
}

fn stop_locked(inner: &mut Option<WatchHandle>) {
    if let Some(mut handle) = inner.take() {
        handle.stop.store(true, Ordering::SeqCst);
        if let Some(thread) = handle.thread.take() {
            let _ = thread.join();
        }
    }
}

/// 开始监听指定项目文件，重复调用会先停止旧的监听
pub fn start_watch(
    app: AppHandle,
    state: &WatchState,
    dir: &str,
    files: &[String],
) -> Result<(), String> {
    let mut targets: HashMap<String, PathBuf> = HashMap::new();
    for file in files {
        let path = project_file_path(dir, file).map_err(|error| error.to_string())?;
        targets.insert(file.clone(), path);
    }

    let mut initial: HashMap<String, Option<u64>> = HashMap::new();
    for (file, path) in &targets {
        let mtime = mtime_ms(path).map_err(|error| error.to_string())?;
        initial.insert(file.clone(), mtime);
    }

    {
        let mut guard = state
            .inner
            .lock()
            .map_err(|_| "监听状态锁异常".to_string())?;
        stop_locked(&mut guard);
    }

    let stop = Arc::new(AtomicBool::new(false));
    let stop_flag = Arc::clone(&stop);
    let thread = thread::spawn(move || {
        let mut snapshot = initial;
        while !stop_flag.load(Ordering::SeqCst) {
            for _ in 0..POLL_STEPS_PER_ROUND {
                if stop_flag.load(Ordering::SeqCst) {
                    return;
                }
                thread::sleep(POLL_STEP);
            }
            for (file, path) in &targets {
                let current = mtime_ms(path).ok().flatten();
                let previous = snapshot.get(file).copied().flatten();
                if current != previous {
                    snapshot.insert(file.clone(), current);
                    let _ = app.emit(
                        FILE_CHANGED_EVENT,
                        FileChangedPayload {
                            file: file.clone(),
                            mtime_ms: current,
                        },
                    );
                }
            }
        }
    });

    let mut guard = state
        .inner
        .lock()
        .map_err(|_| "监听状态锁异常".to_string())?;
    *guard = Some(WatchHandle {
        stop,
        thread: Some(thread),
    });
    Ok(())
}

/// 停止当前监听
pub fn stop_watch(state: &WatchState) -> Result<(), String> {
    let mut guard = state
        .inner
        .lock()
        .map_err(|_| "监听状态锁异常".to_string())?;
    stop_locked(&mut guard);
    Ok(())
}
