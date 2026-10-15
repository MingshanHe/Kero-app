//! Calls into the Swift code that ships inside the iPhone app (WidgetKit, App
//! Group folder). Until the Swift side is linked these are no-ops.

/// Hand the widget its new data and ask WidgetKit to redraw.
pub fn widget_update(_json: &str) {}
