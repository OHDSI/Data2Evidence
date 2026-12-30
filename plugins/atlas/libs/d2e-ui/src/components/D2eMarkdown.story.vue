<script setup lang="ts">
import D2eMarkdown from "./D2eMarkdown.vue";

const image =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAUAAAAA8CAIAAACYZfTzAAAAlklEQVR42u3TAQkAAAjAsEc3ujmUwRIcXg1wlgRgYMDAgIHBwICBAQMDBgYDAwYGDAwGBgwMGBgwMBgYMDBgYMDAYGDAwICBwcCAgQEDAwYGAwMGBgwMGBgMDBgYMDAYGDAwYGDAwGBgwMCAgcHAgIEBAwMGBgMDBgYMDBgYDAwYGDAwGBgwMGBgwMBgYMDAgIEBA8MDC+C1giw4GROeAAAAAElFTkSuQmCC";

const headings = `# Heading 1
## Heading 2
### Heading 3
#### Heading 4
##### Heading 5
###### Heading 6
Paragraph text`;

const text = `Normal, **bold**, *italic*, ***bold italic***, ~~strikethrough~~ and \`inline code\`.

A [link](https://example.org) and a plain address: https://example.org

> A quote with **bold** text
>
> > A quote inside a quote

Text above the divider

---

Text below the divider`;

const lists = `* Bulleted item
* Bulleted item
  * Nested item
    * Third level

1. Numbered item
2. Numbered item
   1. Nested number
   2. Nested number

- [ ] Open checklist item
- [x] Done checklist item`;

const codeAndTable = `\`\`\`
SELECT person_id
FROM person
WHERE year_of_birth > 1980;
\`\`\`

| Left | Centre | Right |
| :--- | :---: | ---: |
| Plausibility | Pass | 773 |
| Conformance | Fail | 59 |`;

const picture = `![Sample](${image})`;

const everything = [headings, text, lists, codeAndTable, picture].join("\n\n");

const short = `## Heading
Text with **bold** and a [link](https://example.org).

* First item
* Second item`;

const lines = `First line
Second line
Third line`;

const sizes = ["small", "medium", "large"] as const;
</script>

<template>
  <Story title="D2eMarkdown" group="components">
    <Variant title="all formats">
      <D2eMarkdown :content="everything" />
    </Variant>

    <Variant title="headings">
      <D2eMarkdown :content="headings" />
    </Variant>

    <Variant title="text, links, quotes, divider">
      <D2eMarkdown :content="text" />
    </Variant>

    <Variant title="lists">
      <D2eMarkdown :content="lists" />
    </Variant>

    <Variant title="code and table">
      <D2eMarkdown :content="codeAndTable" />
    </Variant>

    <Variant title="image">
      <D2eMarkdown :content="picture" />
    </Variant>

    <Variant title="sizes">
      <div style="display: flex; gap: 32px; flex-wrap: wrap">
        <div v-for="size in sizes" :key="size" style="flex: 1 1 180px">
          <code>{{ size }}</code>
          <D2eMarkdown :content="short" :size="size" />
        </div>
      </div>
    </Variant>

    <Variant title="line breaks">
      <div style="display: flex; gap: 32px">
        <div style="flex: 1">
          <code>breaks on</code>
          <D2eMarkdown :content="lines" />
        </div>
        <div style="flex: 1">
          <code>breaks off</code>
          <D2eMarkdown :content="lines" :breaks="false" />
        </div>
      </div>
    </Variant>

    <Variant title="raw HTML stays text">
      <D2eMarkdown content="<b>Not bold</b> and **bold**" />
    </Variant>
  </Story>
</template>
