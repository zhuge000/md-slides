use std::env;

fn normalize(value: &str) -> Option<&'static str> {
  let lower = value.to_ascii_lowercase().replace('_', "-");
  if lower == "zh" || lower.starts_with("zh-") {
    Some("zh")
  } else if lower == "ja" || lower.starts_with("ja-") {
    Some("ja")
  } else if lower == "en" || lower.starts_with("en-") {
    Some("en")
  } else {
    None
  }
}

pub fn initialization_script() -> Option<String> {
  let mut args = env::args();
  let _ = args.next();
  let mut override_locale = None;
  while let Some(arg) = args.next() {
    let value = if let Some(v) = arg.strip_prefix("--lang=") {
      Some(v.to_string())
    } else if arg == "--lang" {
      args.next()
    } else {
      None
    };
    if let Some(value) = value {
      if let Some(locale) = normalize(&value) {
        override_locale = Some(locale);
        break;
      }
    }
  }
  if override_locale.is_none() {
    override_locale = env::var("MD_SLIDES_LOCALE").ok().and_then(|v| normalize(&v));
  }
  override_locale.map(|locale| format!("window.__MD_SLIDES_LOCALE__ = \"{locale}\";"))
}
