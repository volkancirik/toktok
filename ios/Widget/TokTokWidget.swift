import SwiftUI
import WidgetKit

/// The widgets and the Live Activity come in a later step. For now the bundle has one widget that shows the name.
@main
struct TokTokWidgets: WidgetBundle {
  var body: some Widget { NameWidget() }
}

struct NameWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "name", provider: Provider()) { _ in
      Text("TokTok").containerBackground(.fill.tertiary, for: .widget)
    }
    .configurationDisplayName("TokTok")
    .supportedFamilies([.systemSmall])
  }
}

struct Entry: TimelineEntry {
  let date: Date
}

struct Provider: TimelineProvider {
  func placeholder(in context: Context) -> Entry { Entry(date: .now) }
  func getSnapshot(in context: Context, completion: @escaping (Entry) -> Void) { completion(Entry(date: .now)) }
  func getTimeline(in context: Context, completion: @escaping (Timeline<Entry>) -> Void) {
    completion(Timeline(entries: [Entry(date: .now)], policy: .never))
  }
}
