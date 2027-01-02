package com.volkancirik.toktok.kit

/**
 * Reads the server-sent events of `GET /api/v1/stream`, one line at a time.
 *
 * An event is one or more `data:` lines and an empty line. A line that starts with `:` is a beat: it only shows that the line still works.
 */
class EventLines {
  private val data = mutableListOf<String>()

  /** Takes one line without its line break. At the empty line after an event, it gives the data of that event. */
  fun take(line: String): String? {
    if (line.isEmpty()) {
      if (data.isEmpty()) return null
      return data.joinToString("\n").also { data.clear() }
    }
    if (!line.startsWith("data:")) return null
    val value = line.substring(5)
    data.add(if (value.startsWith(" ")) value.substring(1) else value)
    return null
  }
}
