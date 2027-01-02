package com.volkancirik.toktok

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.wrapContentHeight
import androidx.compose.foundation.pager.VerticalPager
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.ExperimentalComposeUiApi
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.testTagsAsResourceId
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.layout.Placeable
import androidx.compose.ui.layout.SubcomposeLayout
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.volkancirik.toktok.kit.Agent
import com.volkancirik.toktok.kit.Feed
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/** A dialog or a menu is a window of its own, so it needs the test tags as ids again (see Root). */
@OptIn(ExperimentalComposeUiApi::class)
private val Tags = Modifier.semantics { testTagsAsResourceId = true }

/** The option "Type something else" of a menu: your own words go into the field of the menu. */
private data class Own(val agent: Agent, val index: Int)

/** The feed: one agent on the screen at a time, in the order of need. Swipe up for the next one. As `FeedView.swift` of the iPhone app. */
@Composable
fun FeedScreen(computer: Computer) {
  // The cards that you saw. They keep their places when the order of need changes.
  var seen by rememberSaveable { mutableStateOf(listOf<String>()) }
  var own by remember { mutableStateOf<Own?>(null) }
  var full by remember { mutableStateOf<Agent.Menu?>(null) }
  val scope = rememberCoroutineScope()
  val shown = Feed.order(seen, computer.agents)

  Box(Modifier.fillMaxSize()) {
    Column(Modifier.fillMaxSize()) {
      Bar(computer)
      if (shown.isEmpty()) {
        Empty(computer)
      } else {
        val pager = rememberPagerState { shown.size }
        val current = shown.getOrNull(pager.currentPage)
        VerticalPager(state = pager, key = { shown[it].key }, modifier = Modifier.fillMaxSize()) { page ->
          val a = shown[page]
          Card(
            a,
            choose = { i -> if (a.menu?.options?.getOrNull(i)?.free == true) own = Own(a, i) else scope.launch { computer.answer(a, i) } },
            reply = { r -> scope.launch { computer.reply(a, r) } },
            showAll = { full = it },
          )
        }
        LaunchedEffect(current?.key) { current?.key?.let { if (it !in seen) seen = seen + it } }
        // A card that stays on the screen for a moment is seen, as on the web page. A quick swipe past it is not.
        LaunchedEffect(current?.key) {
          val a = current ?: return@LaunchedEffect
          delay(1_500)
          computer.seen(a)
        }
      }
    }
    Note(computer, Modifier.align(Alignment.BottomCenter))
  }
  own?.let { o -> OwnAnswer(computer, o) { own = null } }
  full?.let { m -> FullApproval(m) { full = null } }
}

@Composable
private fun Bar(computer: Computer) {
  var open by remember { mutableStateOf(false) }
  val state = when (val l = computer.line) {
    Computer.Line.Connecting -> "Connecting…"
    Computer.Line.Live -> if (computer.demo) "Demo" else "Live"
    is Computer.Line.Away -> l.words
    is Computer.Line.Stopped -> l.words
  }
  Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
    Text("TokTok", style = MaterialTheme.typography.titleMedium)
    Spacer(Modifier.width(12.dp))
    // A long problem takes the room up to the name, and the button stays at the edge.
    Text(
      state, style = MaterialTheme.typography.bodySmall, color = Palette.quiet, maxLines = 2,
      overflow = TextOverflow.Ellipsis, textAlign = TextAlign.End, modifier = Modifier.weight(1f).testTag("line"),
    )
    Box {
      TextButton(onClick = { open = true }, modifier = Modifier.testTag("more")) { Text("⋯", fontSize = 22.sp) }
      DropdownMenu(expanded = open, onDismissRequest = { open = false }, modifier = Tags) {
        DropdownMenuItem(
          text = { Text(if (computer.demo) "Leave the demo" else "Forget this computer") },
          onClick = { open = false; computer.forget() }, modifier = Modifier.testTag("forget"),
        )
      }
    }
  }
}

@Composable
private fun Empty(computer: Computer) {
  Column(Modifier.fillMaxSize().padding(24.dp), verticalArrangement = Arrangement.Center, horizontalAlignment = Alignment.CenterHorizontally) {
    if (computer.line is Computer.Line.Stopped) {
      Button(onClick = { computer.forget() }, modifier = Modifier.testTag("pair again")) { Text("Pair again") }
    } else {
      Text(if (computer.loading) "Looks for your agents" else "No agents are open", style = MaterialTheme.typography.titleMedium)
      if (!computer.loading) Text("Start one in your terminal.", color = Palette.quiet)
    }
  }
}

/** A short message after a tap. It goes after some seconds: longer words stay longer. */
@Composable
private fun Note(computer: Computer, modifier: Modifier) {
  val text = computer.note ?: return
  LaunchedEffect(text) {
    delay(maxOf(3_000L, text.length * 1_000L / 18))
    if (computer.note == text) computer.note = null
  }
  val shape = RoundedCornerShape(14.dp)
  Box(modifier.padding(16.dp).shadow(6.dp, shape).background(Palette.panel, shape).testTag("note")) {
    Text(text, modifier = Modifier.padding(12.dp), style = MaterialTheme.typography.bodyMedium)
  }
}

/** One agent: why it is here, what it did or asks, the choices, and who it is. */
@Composable
private fun Card(a: Agent, choose: (Int) -> Unit, reply: (Agent.Reply) -> Unit, showAll: (Agent.Menu) -> Unit) {
  // The color of the agent draws only the frame. Its width is the state: wide when it needs you, thin while it works, none when it is done.
  val frame = when (a.group) {
    Agent.Group.Waiting, Agent.Group.Trouble -> 4.dp
    Agent.Group.Working -> 1.5.dp
    Agent.Group.Done, Agent.Group.Idle -> 0.dp
  }
  val shape = RoundedCornerShape(36.dp)
  val mono = MaterialTheme.typography.bodyLarge.copy(fontFamily = FontFamily.Monospace)
  // The letters of a card grow up to 1.3 times, as the iPhone app stops at xxLarge: larger ones leave no room for the approval.
  // The bar and the sheets keep the size of the phone.
  val density = LocalDensity.current
  CompositionLocalProvider(LocalDensity provides Density(density.density, minOf(density.fontScale, 1.3f))) { CardBody(a, frame, shape, mono, choose, reply, showAll) }
}

@Composable
private fun CardBody(
  a: Agent, frame: Dp, shape: RoundedCornerShape, mono: TextStyle,
  choose: (Int) -> Unit, reply: (Agent.Reply) -> Unit, showAll: (Agent.Menu) -> Unit,
) {
  val dark = isSystemInDarkTheme()
  Column(
    Modifier.fillMaxSize().padding(4.dp).let { if (frame > 0.dp) it.border(frame, Palette.agent(a.label, dark), shape) else it }.padding(24.dp).testTag("card ${a.key}"),
    verticalArrangement = Arrangement.spacedBy(14.dp),
  ) {
    Text(a.why, style = mono.copy(fontSize = 14.sp), color = Palette.quiet)
    // The middle takes only the room that the other parts leave, so the card is never taller than the screen.
    Box(Modifier.weight(1f).fillMaxWidth().clipToBounds()) { Middle(a, showAll) }
    val menu = a.menu
    if (menu != null) {
      menu.options.forEachIndexed { i, o -> OptionRow(i + 1, o.label, o.note, Modifier.testTag("${a.key} option $i")) { choose(i) } }
    } else {
      a.replies.forEach { r -> OptionRow(null, r.label, null, Modifier.testTag("${a.key} reply ${r.label}")) { reply(r) } }
    }
    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
      Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        Text(a.label, style = mono.copy(fontWeight = FontWeight.SemiBold))
        Text(a.folder, style = mono, color = Palette.quiet, maxLines = 1, overflow = TextOverflow.Ellipsis)
      }
      if (a.title.isNotEmpty()) Text(a.title, style = mono.copy(fontSize = 14.sp), maxLines = 2, overflow = TextOverflow.Ellipsis)
      val facts = listOf(a.branch, a.facts, a.computer ?: "").filter { it.isNotEmpty() }.joinToString(" · ")
      if (facts.isNotEmpty()) Text(facts, style = mono.copy(fontSize = 12.sp), color = Palette.quiet, maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
  }
}

/** The question or the approval, or else the last steps of the session. */
@Composable
private fun Middle(a: Agent, showAll: (Agent.Menu) -> Unit) {
  val menu = a.menu
  val mono = FontFamily.Monospace
  if (menu != null) {
    val all = { showAll(menu) }
    // The first form that fits the card: a small phone or large letters get fewer lines, as `ViewThatFits` of the iPhone app.
    FirstThatFits(all, Form.of(menu).map { form ->
      @Composable {
        Column(verticalArrangement = Arrangement.spacedBy(14.dp)) {
          Text(menu.title, style = MaterialTheme.typography.titleLarge.copy(fontFamily = mono, fontWeight = FontWeight.SemiBold), maxLines = form.title)
          Approval(menu, form, a.folder, a.place, all)
        }
      }
    })
  } else {
    // The last steps stay at the bottom: on a small screen the oldest ones go out at the top.
    Column(Modifier.fillMaxSize().wrapContentHeight(Alignment.Bottom, unbounded = true), verticalArrangement = Arrangement.spacedBy(12.dp, Alignment.Bottom)) {
      val error = a.error
      if (error != null && a.group == Agent.Group.Trouble) Text(error, color = Palette.removed(isSystemInDarkTheme()), maxLines = 4, fontFamily = mono)
      a.steps.takeLast(4).forEach { StepRow(it) }
    }
  }
}

/**
 * The first of [forms] that fits the room that the card leaves. When even the last one is taller, a bar with "Show all" covers the bottom of
 * the room, so you can always read all of it before you answer.
 */
@Composable
private fun FirstThatFits(more: () -> Unit, forms: List<@Composable () -> Unit>) {
  val ground = MaterialTheme.colorScheme.background
  SubcomposeLayout(Modifier.fillMaxSize()) { c ->
    val free = c.copy(minWidth = 0, minHeight = 0)
    var main = emptyList<Placeable>()
    for ((i, form) in forms.withIndex()) {
      main = subcompose("form $i", form).map { it.measure(free.copy(maxHeight = Constraints.Infinity)) }
      if ((main.maxOfOrNull { it.height } ?: 0) <= c.maxHeight) break
    }
    val cut = (main.maxOfOrNull { it.height } ?: 0) > c.maxHeight
    val bar = if (!cut) emptyList() else subcompose("more") {
      Box(Modifier.fillMaxWidth().background(ground)) { ShowAll(more) }
    }.map { it.measure(free) }
    layout(c.maxWidth, c.maxHeight) {
      main.forEach { it.place(0, 0) }
      bar.forEach { it.place(0, c.maxHeight - it.height) }
    }
  }
}

/** The card can cut this text: it has more lines, or more letters than these lines hold on a small phone. */
private fun long(text: String, lines: Int) = text.split("\n").size > lines || text.length > lines * 22

/** How much of an approval a card shows: lines of the title, of the command, of a change or of the context, and files of a loss. */
private data class Form(val title: Int, val lines: Int, val files: Int, val label: Boolean = true) {
  companion object {
    /** From the whole approval to its shortest form. */
    fun of(menu: Agent.Menu) = when {
      menu.kind == "trust" -> listOf(Form(3, 3, 0), Form(2, 0, 0))
      menu.edit != null -> listOf(Form(3, 10, 0), Form(3, 6, 0), Form(2, 3, 0), Form(2, 0, 0))
      menu.command != null -> listOf(Form(3, 12, 5), Form(3, 6, 3), Form(2, 3, 1), Form(2, 1, 0, label = false))
      else -> listOf(Form(3, 12, 0), Form(3, 6, 0), Form(2, 3, 0))
    }
  }
}

/**
 * What an approval allows, before you answer, as `approvalScene` in `public/clip.js`: the command and the files that it deletes, the change
 * of a file, or the folder that the agent may work in.
 */
@Composable
private fun Approval(menu: Agent.Menu, form: Form, folder: String, place: String, all: () -> Unit) {
  val quiet = Palette.quiet
  val mono = FontFamily.Monospace
  val edit = menu.edit
  val command = menu.command
  when {
    menu.kind == "trust" -> Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
      Text("May it work in this folder?", color = quiet, fontFamily = mono, fontSize = 14.sp)
      Text(folder, style = MaterialTheme.typography.headlineSmall.copy(fontFamily = mono, fontWeight = FontWeight.SemiBold), maxLines = 2)
      if (place.isNotEmpty() && form.lines > 0) Text(place, color = quiet, fontFamily = mono, fontSize = 12.sp, maxLines = form.lines)
    }
    edit != null -> Change(edit, room = form.lines, all = all)
    command != null -> Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
      // With `part`, the start of the command is not in the menu at all: the agent shows only the end of it.
      if (form.label || menu.part) {
        Text(
          if (menu.part) "Wants to run. Its start is above the screen of the agent: read it in the terminal on your computer" else "Wants to run",
          color = quiet, fontFamily = mono, fontSize = 14.sp, maxLines = if (form.label) Int.MAX_VALUE else 1, overflow = TextOverflow.Ellipsis,
        )
      }
      // A long command gets smaller letters, as on the web page.
      val size = if (command.length <= 34) 22.sp else if (command.length <= 130) 18.sp else 13.sp
      Text(command, fontFamily = mono, fontWeight = FontWeight.SemiBold, fontSize = size, maxLines = form.lines, overflow = TextOverflow.Ellipsis, modifier = Modifier.testTag("command"))
      menu.loss?.let { Loss(it, room = form.files) }
      if (long(command, form.lines) || (menu.loss?.files?.size ?: 0) > form.files) ShowAll(all)
    }
    menu.context.isNotEmpty() -> Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
      Text("Wants your approval", color = quiet, fontFamily = mono, fontSize = 14.sp)
      val text = menu.context.joinToString("\n")
      Text(text, fontFamily = mono, fontSize = 13.sp, maxLines = form.lines, overflow = TextOverflow.Ellipsis)
      if (long(text, form.lines)) ShowAll(all)
    }
  }
}

@Composable
private fun ShowAll(all: () -> Unit) {
  TextButton(onClick = all, modifier = Modifier.testTag("show all")) { Text("Show all", fontWeight = FontWeight.SemiBold) }
}

/** The change of a file that the agent wants to make: its name, how many lines come and go, and the first of them. */
@Composable
private fun Change(change: Agent.Change, room: Int, all: () -> Unit = {}, cut: Boolean = true) {
  val dark = isSystemInDarkTheme()
  val quiet = Palette.quiet
  val mono = FontFamily.Monospace
  val gone = change.del.take(if (cut) minOf(6, room) else room)
  val come = change.add.take(maxOf(0, room - gone.size))
  val rest = change.plus + change.minus - gone.size - come.size
  Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
    Text(change.words, color = quiet, fontFamily = mono, fontSize = 14.sp)
    Text(change.name, fontFamily = mono, fontWeight = FontWeight.SemiBold, fontSize = 22.sp, maxLines = if (cut) 1 else Int.MAX_VALUE, overflow = TextOverflow.Ellipsis)
    Text(change.lines, color = quiet, fontFamily = mono, fontSize = 14.sp)
    gone.forEach { Sign("−", Palette.removed(dark), it, gone = true, cut = cut) }
    come.forEach { Sign("+", Palette.added(dark), it, cut = cut) }
    if (rest > 0) Text("and ${Agent.Loss.count(rest, "more line")}", color = quiet, fontFamily = mono, fontSize = 13.sp)
    // The sheet shows each line that TokTok sent, in full.
    if (cut && (change.add.size + change.del.size > gone.size + come.size || (gone + come).any { it.length > 30 })) ShowAll(all)
  }
}

/** One line of a change. The sign has the color, and the line has the color of the text, so that it is easy to read, also without the color. */
@Composable
private fun Sign(sign: String, color: Color, text: String, gone: Boolean = false, cut: Boolean = true) {
  Text(
    buildAnnotatedString {
      withStyle(SpanStyle(color = color, fontWeight = FontWeight.Bold)) { append("$sign ") }
      withStyle(SpanStyle(textDecoration = if (gone) TextDecoration.LineThrough else null)) { append(text) }
    },
    fontFamily = FontFamily.Monospace, fontSize = 13.sp, maxLines = if (cut) 1 else Int.MAX_VALUE, overflow = TextOverflow.Ellipsis,
  )
}

/** The files that a command deletes, with a bar for the lines of each, as on the web page. */
@Composable
private fun Loss(loss: Agent.Loss, room: Int) {
  val red = Palette.removed(isSystemInDarkTheme())
  val quiet = Palette.quiet
  val mono = FontFamily.Monospace
  val files = loss.files.take(room)
  val most = maxOf(1, files.mapNotNull { it.lines }.maxOrNull() ?: 0)
  val shared = loss.shared
  Column(verticalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.testTag("loss")) {
    Text(loss.words, color = red, fontFamily = mono, fontWeight = FontWeight.SemiBold, fontSize = 14.sp)
    // The same file can come two times, as in `rm a.txt a.txt`: the place in the list is the name of the row.
    files.forEach { f ->
      Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
        Text(f.file.drop(shared.length), fontFamily = mono, fontSize = 13.sp, maxLines = 1, overflow = TextOverflow.StartEllipsis, modifier = Modifier.weight(1f))
        Box(Modifier.width((84f * (f.lines ?: 0) / most).dp).height(6.dp).background(red.copy(alpha = 0.7f), RoundedCornerShape(3.dp)))
        Text(f.lines?.let(Agent.Loss::number) ?: "${(f.bytes + 1023) / 1024} KB", fontFamily = mono, fontSize = 13.sp)
      }
    }
    // Without rows, the words above already give the number of files.
    if (files.isNotEmpty() && loss.count > files.size) {
      Text(if (loss.more) "and more files" else "and ${Agent.Loss.count(loss.count - files.size, "more file")}", color = quiet, fontFamily = mono, fontSize = 13.sp)
    }
  }
}

/** One step of the session on the card: your message, an answer, a command or an edit. */
@Composable
private fun StepRow(s: Agent.Step) {
  val quiet = Palette.quiet
  val dark = isSystemInDarkTheme()
  val mono = FontFamily.Monospace
  when (s.kind) {
    "user" -> Text("You: ${s.text ?: ""}", color = quiet, fontFamily = mono, maxLines = 3, overflow = TextOverflow.Ellipsis)
    "say" -> Text(s.text ?: "", fontFamily = mono, maxLines = 8, overflow = TextOverflow.Ellipsis)
    "run" -> Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
      val (mark, color) = when (s.ok) {
        true -> "✓" to Palette.added(dark)
        false -> "✗" to Palette.removed(dark)
        null -> "›" to quiet
      }
      Text(buildAnnotatedString { withStyle(SpanStyle(color = color, fontWeight = FontWeight.Bold)) { append("$mark ") }; append(s.cmd ?: "") }, fontFamily = mono, maxLines = 2, overflow = TextOverflow.Ellipsis)
      s.out.lastOrNull()?.let { Text(it, color = quiet, fontFamily = mono, fontSize = 13.sp, maxLines = 1, overflow = TextOverflow.Ellipsis) }
    }
    "edit" -> Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
      Text(
        buildAnnotatedString {
          append(s.file ?: "")
          withStyle(SpanStyle(color = Palette.added(dark))) { append("  +${s.plus}") }
          withStyle(SpanStyle(color = Palette.removed(dark))) { append("  −${s.minus}") }
        },
        fontFamily = mono, maxLines = 1, overflow = TextOverflow.Ellipsis,
      )
      s.add.take(2).forEach { Sign("+", Palette.added(dark), it) }
    }
    "screen" -> Text(s.cmd ?: s.text ?: "", fontFamily = mono, maxLines = 4, overflow = TextOverflow.Ellipsis)
  }
}

/** A choice: its number, its label and its note. */
@Composable
private fun OptionRow(number: Int?, label: String, note: String?, modifier: Modifier, tap: () -> Unit) {
  Box(modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(Palette.panel).clickable(onClick = tap)) {
    Row(Modifier.padding(14.dp), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
      number?.let { Text("$it", color = Palette.quiet, fontFamily = FontFamily.Monospace) }
      Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
        Text(label, fontFamily = FontFamily.Monospace)
        note?.let { Text(it, color = Palette.quiet, fontFamily = FontFamily.Monospace, fontSize = 13.sp) }
      }
    }
  }
}

/** Your own answer to a question: TokTok types it into the field of the menu, and then presses Enter. */
@Composable
private fun OwnAnswer(computer: Computer, own: Own, close: () -> Unit) {
  var words by rememberSaveable { mutableStateOf("") }
  var busy by remember { mutableStateOf(false) }
  val scope = rememberCoroutineScope()
  val focus = remember { FocusRequester() }
  AlertDialog(
    onDismissRequest = close,
    modifier = Tags,
    title = { Text(own.agent.menu?.title ?: "") },
    text = {
      Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        OutlinedTextField(words, { words = it }, placeholder = { Text("Your answer") }, modifier = Modifier.fillMaxWidth().focusRequester(focus).testTag("own"))
        // Why the answer did not go out. The dialog covers the note of the feed.
        computer.note?.let { Text(it, color = Palette.quiet, modifier = Modifier.testTag("own note")) }
      }
    },
    confirmButton = {
      TextButton(
        onClick = { busy = true; scope.launch { if (computer.answer(own.agent, own.index, words.trim())) close(); busy = false } },
        enabled = !busy && words.isNotBlank(), modifier = Modifier.testTag("send"),
      ) { Text("Send") }
    },
    dismissButton = { TextButton(onClick = close) { Text("Cancel") } },
  )
  LaunchedEffect(Unit) { focus.requestFocus() }
}

/** All of the text of an approval, in a window that scrolls: the card has no room for a long command or change. */
@Composable
private fun FullApproval(menu: Agent.Menu, close: () -> Unit) {
  AlertDialog(
    onDismissRequest = close,
    modifier = Tags,
    title = { Text(menu.title) },
    text = {
      SelectionContainer {
        Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(12.dp)) {
          val edit = menu.edit
          val command = menu.command
          when {
            edit != null -> Change(edit, room = edit.add.size + edit.del.size, cut = false)
            command != null -> {
              Text(command, fontFamily = FontFamily.Monospace, fontWeight = FontWeight.SemiBold, fontSize = 13.sp)
              menu.loss?.let { Loss(it, room = it.files.size) }
            }
            else -> Text(menu.context.joinToString("\n"), fontFamily = FontFamily.Monospace, fontSize = 13.sp)
          }
        }
      }
    },
    confirmButton = { TextButton(onClick = close, modifier = Modifier.testTag("show all done")) { Text("Done") } },
  )
}
