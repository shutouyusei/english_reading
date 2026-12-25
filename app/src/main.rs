mod byte_range;
mod content;
mod cursor;
mod ipc;
mod path_resolver;
mod platform;
mod recordings;
mod records;
#[cfg(test)]
mod test_dir;

use std::borrow::Cow;
use std::path::PathBuf;
use tao::event::{Event, StartCause, WindowEvent};
use tao::event_loop::{ControlFlow, EventLoopBuilder};
use tao::window::WindowBuilder;
use wry::{PermissionKind, PermissionResponse, WebViewBuilder};

enum UserEvent {
    EvaluateScript(String),
}

fn main() -> wry::Result<()> {
    let env: std::collections::HashMap<String, String> = std::env::vars().collect();
    let current_dir = std::env::current_dir().expect("cannot get the current directory");
    let repo_root = platform::resolve_repo_root(&env, &current_dir);

    let home = home_dir();
    let data_dir = platform::default_data_dir(&home);
    std::fs::create_dir_all(&data_dir).ok();
    std::fs::create_dir_all(data_dir.join("audio")).ok();

    let event_loop = EventLoopBuilder::<UserEvent>::with_user_event().build();
    let window = WindowBuilder::new()
        .with_title("TOEFL Study")
        .with_inner_size(tao::dpi::LogicalSize::new(1200.0, 820.0))
        .build(&event_loop)
        .expect("cannot create the window");

    let ipc_handler = {
        let proxy = event_loop.create_proxy();
        let data_dir = data_dir.clone();
        move |req: wry::http::Request<String>| {
            let raw = req.body().clone();
            let proxy = proxy.clone();
            let data_dir = data_dir.clone();
            std::thread::spawn(move || match ipc::parse_ipc_request(&raw) {
                Ok(request) => {
                    let script = ipc::dispatch(&request, &data_dir);
                    let _ = proxy.send_event(UserEvent::EvaluateScript(script));
                }
                Err(error) => {
                    eprintln!("cannot parse the IPC message: {raw}");
                    if let Some(script) = ipc::format_parse_failure_script(&raw, &error) {
                        let _ = proxy.send_event(UserEvent::EvaluateScript(script));
                    }
                }
            });
        }
    };

    let builder = WebViewBuilder::new()
        .with_url("app://local/app/ui/index.html")
        .with_ipc_handler(ipc_handler)
        // Only the screens of this app are ever shown. macOS still asks the learner once.
        .with_permission_handler(|kind| match kind {
            PermissionKind::Microphone => PermissionResponse::Allow,
            _ => PermissionResponse::Default,
        })
        .with_custom_protocol("app".into(), serve_files(repo_root))
        .with_custom_protocol("audio".into(), serve_files(data_dir.join("audio")));

    // Linux: tao's window is GTK, so the WebView is also put in the same window as a
    // GTK widget. `build(&window)` takes the X11 child-window path, which assumes you
    // run the GTK loop yourself, so nothing is drawn when it is combined with tao.
    #[cfg(target_os = "linux")]
    let webview = {
        use tao::platform::unix::WindowExtUnix;
        use wry::WebViewBuilderExtUnix;
        let vbox = window.default_vbox().expect("cannot get the default GTK container");
        builder.build_gtk(vbox).expect("cannot create the WebView")
    };
    #[cfg(not(target_os = "linux"))]
    let webview = builder.build(&window).expect("cannot create the WebView");

    event_loop.run(move |event, _, control_flow| {
        *control_flow = ControlFlow::Wait;
        match event {
            Event::NewEvents(StartCause::Init) => {
                platform::install_macos_menu();
                cursor::keep_web_cursor();
            }
            Event::WindowEvent { event: WindowEvent::CloseRequested, .. } => {
                *control_flow = ControlFlow::Exit;
            }
            Event::UserEvent(UserEvent::EvaluateScript(script)) => {
                let _ = webview.evaluate_script(&script);
            }
            _ => {}
        }
    });
}

/// The handler of a custom protocol that serves the files under `root`.
fn serve_files(root: PathBuf) -> impl Fn(&str, http::Request<Vec<u8>>) -> http::Response<Cow<'static, [u8]>> {
    move |_id, req| {
        let range = req.headers().get("Range").and_then(|v| v.to_str().ok());
        let (status, headers, body) = content::respond(&root, req.uri().path(), range);
        let mut builder = http::Response::builder().status(status);
        for (key, value) in headers {
            builder = builder.header(key, value);
        }
        builder.body(Cow::from(body)).expect("failed to build the response")
    }
}

#[cfg(any(target_os = "macos", target_os = "linux"))]
fn home_dir() -> PathBuf {
    std::env::var("HOME").map(PathBuf::from).expect("HOME is not set")
}

#[cfg(target_os = "windows")]
fn home_dir() -> PathBuf {
    std::env::var("USERPROFILE")
        .map(PathBuf::from)
        .expect("USERPROFILE is not set")
}
