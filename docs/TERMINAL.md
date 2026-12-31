# Terminal views for the Node target

A TermNode describes content, children, row or column layout and styling.
Build the tree without writing to stdout. Store the value or pass it to a
different component. Terminal.render returns a string. Terminal.show writes
a complete frame with a trailing newline. Styling is enabled only on a TTY
when NO_COLOR is absent and TERM is not dumb.

```pengu
import {Terminal,TermNode} from "packages/pgx/terminal.pg";
component Greeting {
    function main():void {
        const name=Terminal.text("Ная");
        const row=Terminal.group([Terminal.text("Hello"),name],false,1,"1;36");
        Terminal.show(row);
    }
}
export {Greeting}
```

Terminal.group takes an array of children, a column flag, a gap in spaces
or lines, and numeric SGR attributes. Terminal.frame adds a top margin,
a height in rows and optional vertical clipping. Leaf content is plain text.
The Node adapter filters terminal control characters and emits styling.

Terminal.layout(node,width,color) wraps rows by grapheme cluster. Width
zero disables wrapping. Wide CJK and emoji normally take two cells and
ambiguous-width characters take one. Actual terminal font metrics may vary.
The layout is linear and does not implement Flexbox constraints.

## Live sessions

Import TerminalInput from packages/pgx/terminal-input.pg for async input.
Call Terminal.begin() once and put Terminal.finish() in a finally block.
Use Terminal.paint(view) for the first frame and after changes. On a TTY
the renderer uses the alternate screen and rewrites only changed lines.
A resize invalidates the frame. Redirected output uses plain snapshots.

Await TerminalInput.readKey(). An empty string signals EOF or Ctrl+C.
Printable text starts with a colon. Named events include @up, @down,
@left, @right, @return, @escape, @ctrl:a and @resize. On @resize repaint
without dispatching a key. Terminal.finish() restores the previous input
mode, cursor and screen. The asynchronous host requires JSPI support.
