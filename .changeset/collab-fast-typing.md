---
"@viveeditor/collab": patch
---

Fast typing on a slow device no longer stops shared editing. The provider sends at most ten cursor updates a second (the latest one always goes out), so the server's presence limit no longer closes the connection with 4429, and after a reconnect it waits for the server's state before sending edits, so a change typed during the reconnect is no longer refused as a gap with 4422 and the writer keeps syncing.
