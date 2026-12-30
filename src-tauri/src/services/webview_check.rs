//! 启动前检查各平台的 WebView 运行时，缺失时给出原生提示并打开安装页面。

const MESSAGE: &str = "MD Slides 无法启动：缺少必需的 WebView 运行时。\n\
MD Slides cannot start: the required WebView runtime is missing.\n\n\
请点击“确定”打开官方安装/说明页面，安装完成后重新运行本程序。\n\
Click OK to open the official installation page, then restart this app.";

pub fn ensure_webview() {
  #[cfg(target_os = "windows")]
  windows::ensure();
  #[cfg(target_os = "macos")]
  macos::ensure();
  #[cfg(target_os = "linux")]
  linux::ensure();
}

#[cfg(target_os = "windows")]
mod windows {
  use std::ffi::OsStr;
  use std::os::windows::ffi::OsStrExt;

  const CLSID: &str = "{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}";
  const URL: &str = "https://go.microsoft.com/fwlink/p/?LinkId=2124703";
  const HKEY_LOCAL_MACHINE: usize = 0x8000_0002;
  const HKEY_CURRENT_USER: usize = 0x8000_0001;
  const KEY_QUERY_VALUE: u32 = 0x0001;
  const REG_SZ: u32 = 1;
  const MB_ICONERROR: u32 = 0x0010;
  const MB_OKCANCEL: u32 = 0x0002;
  const IDOK: i32 = 1;

  type Hkey = usize;

  #[link(name = "advapi32")]
  extern "system" {
    fn RegOpenKeyExW(
      hkey: Hkey,
      sub_key: *const u16,
      options: u32,
      access: u32,
      result: *mut Hkey,
    ) -> i32;
    fn RegQueryValueExW(
      hkey: Hkey,
      value_name: *const u16,
      reserved: *mut u32,
      kind: *mut u32,
      data: *mut u8,
      len: *mut u32,
    ) -> i32;
    fn RegCloseKey(hkey: Hkey) -> i32;
  }

  #[link(name = "user32")]
  extern "system" {
    fn MessageBoxW(hwnd: Hkey, text: *const u16, caption: *const u16, kind: u32) -> i32;
  }

  #[link(name = "shell32")]
  extern "system" {
    fn ShellExecuteW(
      hwnd: Hkey,
      operation: *const u16,
      file: *const u16,
      params: *const u16,
      directory: *const u16,
      show_cmd: i32,
    ) -> Hkey;
  }

  fn wide(value: &str) -> Vec<u16> {
    OsStr::new(value).encode_wide().chain(std::iter::once(0)).collect()
  }

  fn version_positive(version: &str) -> bool {
    let mut parts = version.split('.').map(|part| part.parse::<u32>().unwrap_or(0));
    let major = parts.next().unwrap_or(0);
    let minor = parts.next().unwrap_or(0);
    let build = parts.next().unwrap_or(0);
    let revision = parts.next().unwrap_or(0);
    (major, minor, build, revision) > (0, 0, 0, 0)
  }

  fn has_pv(root: Hkey, sub_key: &str) -> bool {
    let mut key: Hkey = 0;
    let sub = wide(sub_key);
    if unsafe { RegOpenKeyExW(root, sub.as_ptr(), 0, KEY_QUERY_VALUE, &mut key) } != 0 {
      return false;
    }
    let mut kind = 0u32;
    let mut buffer = [0u16; 64];
    let mut len = (buffer.len() * 2) as u32;
    let status = unsafe {
      RegQueryValueExW(
        key,
        wide("pv").as_ptr(),
        std::ptr::null_mut(),
        &mut kind,
        buffer.as_mut_ptr() as *mut u8,
        &mut len,
      )
    };
    unsafe { RegCloseKey(key) };
    if status != 0 || kind != REG_SZ {
      return false;
    }
    let count = (len as usize / 2).min(buffer.len());
    let version = String::from_utf16_lossy(&buffer[..count]);
    version_positive(version.trim_matches('\0').trim())
  }

  pub(super) fn ensure() {
    let machine = format!("SOFTWARE\\WOW6432Node\\Microsoft\\EdgeUpdate\\Clients\\{CLSID}");
    let machine_native = format!("SOFTWARE\\Microsoft\\EdgeUpdate\\Clients\\{CLSID}");
    let user = format!("Software\\Microsoft\\EdgeUpdate\\Clients\\{CLSID}");
    let installed = has_pv(HKEY_LOCAL_MACHINE, &machine)
      || has_pv(HKEY_LOCAL_MACHINE, &machine_native)
      || has_pv(HKEY_CURRENT_USER, &user);
    if installed {
      return;
    }
    let answer = unsafe {
      MessageBoxW(
        0,
        wide(super::MESSAGE).as_ptr(),
        wide("MD Slides").as_ptr(),
        MB_ICONERROR | MB_OKCANCEL,
      )
    };
    if answer == IDOK {
      unsafe {
        ShellExecuteW(
          0,
          wide("open").as_ptr(),
          wide(URL).as_ptr(),
          std::ptr::null(),
          std::ptr::null(),
          1,
        );
      }
    }
  }
}

#[cfg(target_os = "macos")]
mod macos {
  use std::path::Path;
  use std::process::Command;

  const URL: &str = "https://support.apple.com/zh-cn/HT204412";

  pub(super) fn ensure() {
    if Path::new("/System/Library/Frameworks/WebKit.framework").exists() {
      return;
    }
    let escaped = super::MESSAGE
      .replace('\\', "\\\\")
      .replace('"', "\\\"")
      .replace('\n', "\\n");
    let script = format!(
      "display dialog \"{escaped}\" with title \"MD Slides\" buttons {{\"打开下载页\", \"取消\"}} default button \"打开下载页\""
    );
    if let Ok(output) = Command::new("osascript").args(["-e", script.as_str()]).output() {
      if output.status.success() && String::from_utf8_lossy(&output.stdout).trim() == "打开下载页" {
        let _ = Command::new("open").arg(URL).status();
      }
    }
  }
}

#[cfg(target_os = "linux")]
mod linux {
  use std::process::Command;

  const URL: &str = "https://v2.tauri.app/start/prerequisites/#linux";

  #[link(name = "dl")]
  extern "C" {
    fn dlopen(filename: *const u8, flags: i32) -> *mut std::ffi::c_void;
  }

  pub(super) fn ensure() {
    let names: [*const u8; 2] = [
      b"libwebkit2gtk-4.1.so.0\0".as_ptr(),
      b"libwebkit2gtk-4.0.so.37\0".as_ptr(),
    ];
    if names.iter().any(|name| unsafe { !dlopen(*name, 1).is_null() }) {
      return;
    }
    eprintln!(
      "MD Slides: missing WebView runtime (libwebkit2gtk-4.1.so.0 / libwebkit2gtk-4.0.so.37).\n{}\n\nUbuntu/Debian: sudo apt install libwebkit2gtk-4.1-0 librsvg2-2\nFedora: sudo dnf install webkit2gtk4.1 librsvg2\nArch: sudo pacman -S webkit2gtk-4.1 librsvg\n\n{URL}",
      super::MESSAGE
    );
    let text_arg = format!("--text={}", super::MESSAGE);
    let confirmed = Command::new("zenity")
      .args([
        "--question",
        "--title=MD Slides",
        text_arg.as_str(),
        "--ok-label=打开安装说明",
        "--cancel-label=退出",
      ])
      .status()
      .map(|status| status.success())
      .or_else(|_| {
        Command::new("kdialog")
          .args(["--yesno", super::MESSAGE, "0", "0"])
          .status()
          .map(|status| status.success())
      })
      .unwrap_or(false);
    if confirmed {
      let _ = Command::new("xdg-open").arg(URL).status();
    }
    std::process::exit(1);
  }
}
