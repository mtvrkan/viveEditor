---
"@viveeditor/ext-track-changes": patch
---

While suggesting, a paragraph inserted into an empty list item you had just added stays a suggestion, so rejecting all changes removes it again. Before, its text could land in the document unmarked. An edit that would join your own suggested list item into the line above and leave an empty filler line behind is now refused instead of corrupting the list.
