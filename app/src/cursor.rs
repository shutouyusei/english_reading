//! Keeps the cursor that a page asks for, such as the hand over a link, on macOS.
//!
//! Another process can put the arrow back each time the mouse moves (seen on macOS 26, with
//! several apps open). WebKit sets a cursor only once, so the hand is lost at once. Chrome sets
//! its cursor again on mouse moves for a similar reason. This does the same.

/// How long after a mouse move the cursor is set again, in seconds. The other process may be
/// later than this app, so once is not enough. Setting a cursor that is still shown does nothing.
#[cfg(target_os = "macos")]
const SET_AGAIN_AFTER: [f64; 7] = [0.002, 0.005, 0.010, 0.020, 0.040, 0.080, 0.160];

/// Starts to watch the mouse. The watching lasts as long as the app.
#[cfg(target_os = "macos")]
pub fn keep_web_cursor() {
    use block2::RcBlock;
    use objc2_app_kit::{NSEvent, NSEventMask};
    use objc2_foundation::NSTimer;
    use std::ptr::NonNull;

    let on_move = RcBlock::new(|event: NonNull<NSEvent>| -> *mut NSEvent {
        for delay in SET_AGAIN_AFTER {
            let set_again = RcBlock::new(|_: NonNull<NSTimer>| set_wanted_cursor_again());
            unsafe {
                NSTimer::scheduledTimerWithTimeInterval_repeats_block(delay, false, &set_again)
            };
        }
        event.as_ptr()
    });
    let monitor = unsafe {
        NSEvent::addLocalMonitorForEventsMatchingMask_handler(NSEventMask::MouseMoved, &on_move)
    };
    std::mem::forget(monitor);
}

/// Sets the cursor that this app wants now, if the mouse is over the page of the active window.
#[cfg(target_os = "macos")]
fn set_wanted_cursor_again() {
    use objc2::MainThreadMarker;
    use objc2_app_kit::{NSApplication, NSCursor};

    let Some(window) = MainThreadMarker::new()
        .and_then(|mtm| NSApplication::sharedApplication(mtm).keyWindow())
    else {
        return;
    };
    let Some(view) = window.contentView() else {
        return;
    };
    let mouse = view.convertPoint_fromView(window.mouseLocationOutsideOfEventStream(), None);
    // The edges are left to macOS, which shows the arrows for resizing there.
    let page = view.bounds();
    let edge = 6.0;
    let inside = |at: f64, start: f64, size: f64| at > start + edge && at < start + size - edge;
    if inside(mouse.x, page.origin.x, page.size.width)
        && inside(mouse.y, page.origin.y, page.size.height)
    {
        NSCursor::currentCursor().set();
    }
}

#[cfg(not(target_os = "macos"))]
pub fn keep_web_cursor() {}
