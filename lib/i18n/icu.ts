/**
 * Names of the arguments an ICU message uses: `{name}`, plural/select arguments
 * and `<tag>` elements. Sorted, deduplicated. No parser package: this walks the
 * text, which is enough to compare two translations of one message.
 */
export function icuArguments(message: string): string[] {
  const names = new Set<string>();
  const stack: ("arg" | "branch")[] = [];
  let i = 0;
  while (i < message.length) {
    const ch = message[i];
    if (ch === "'") {
      if (message[i + 1] === "'") {
        i += 2;
        continue;
      }
      const end = message.indexOf("'", i + 1);
      i = end === -1 ? message.length : end + 1;
      continue;
    }
    if (ch === "{") {
      if (stack[stack.length - 1] === "arg") {
        stack.push("branch");
      } else {
        const match = /^\{\s*([A-Za-z_]\w*)\s*[,}]/.exec(message.slice(i));
        if (match) names.add(match[1]);
        stack.push("arg");
      }
    } else if (ch === "}") {
      stack.pop();
    } else if (ch === "<") {
      const match = /^<\/?([A-Za-z][\w-]*)>/.exec(message.slice(i));
      if (match) names.add(match[1]);
    }
    i += 1;
  }
  return [...names].toSorted();
}
