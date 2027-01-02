package com.volkancirik.toktok.kit

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive

/**
 * Reads the JSON of the computer field by field. A field of the wrong kind reads as missing, so a newer TokTok on the computer does not
 * break the app. Each reader says what it needs: a text, a number, a yes or no, a list or an object.
 */
internal object J {
  fun parse(text: String): JsonElement? = try { Json.parseToJsonElement(text) } catch (_: Exception) { null }

  fun obj(e: JsonElement?): JsonObject? = e as? JsonObject

  fun str(e: JsonElement?): String? = (e as? JsonPrimitive)?.takeIf { it.isString }?.content

  private fun number(e: JsonElement?): String? = (e as? JsonPrimitive)?.takeIf { !it.isString && it !is JsonNull }?.content

  fun int(e: JsonElement?): Int? = number(e)?.toIntOrNull()

  fun long(e: JsonElement?): Long? = number(e)?.toLongOrNull()

  fun bool(e: JsonElement?): Boolean? = number(e)?.let { if (it == "true") true else if (it == "false") false else null }

  fun list(e: JsonElement?): List<JsonElement>? = e as? JsonArray

  /** A list of texts. One entry that is not a text makes the whole list missing, as a strict reader does. */
  fun strs(e: JsonElement?): List<String>? = list(e)?.map { str(it) ?: return null }

  /** The JSON text of a body. The keys come in the order of their names and without the missing ones, so the signature covers the same text each time. */
  fun body(vararg fields: Pair<String, Any?>): String = JsonObject(fields.filter { it.second != null }.sortedBy { it.first }.associate { it.first to of(it.second) }).toString()

  private fun of(v: Any?): JsonElement = when (v) {
    null -> JsonNull
    is JsonElement -> v
    is String -> JsonPrimitive(v)
    is Number -> JsonPrimitive(v)
    is Boolean -> JsonPrimitive(v)
    is Map<*, *> -> JsonObject(v.entries.filter { it.value != null }.sortedBy { it.key.toString() }.associate { it.key.toString() to of(it.value) })
    is List<*> -> JsonArray(v.map(::of))
    else -> throw IllegalArgumentException("No JSON for ${v::class}")
  }
}
