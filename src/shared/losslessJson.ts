const FRACTION = "V2 fractional JSON numbers require __fixed__";
const UNSAFE = "V2 JSON requires canonical safe integers or __big_int__";

/** The node's V2 rule for a numeric token: a safe integer other than -0. */
function wireInteger(token: string): number {
  if (/[.eE]/.test(token)) throw new Error(FRACTION);
  const value = Number(token);
  if (token === "-0" || !Number.isSafeInteger(value)) throw new Error(UNSAFE);
  return value;
}

/** Strict V2 JSON grammar, as the node loads bundle files; duplicate members use the last value. */
export function parseLosslessJson(text: string): unknown {
  if (text.length > 1_048_576) throw new Error("bundle JSON is too large");
  return new JsonReader(text).parse();
}

class JsonReader {
  private offset = 0;
  constructor(private readonly text: string) {}
  parse(): unknown {
    const value = this.value(0);
    this.whitespace();
    if (this.offset !== this.text.length) this.fail();
    return value;
  }
  private fail(): never { throw new Error(`invalid bundle JSON at character ${this.offset}`); }
  private whitespace(): void {
    while (/[\t\n\r ]/.test(this.text[this.offset] ?? "!")) this.offset++;
  }
  private consume(token: string): boolean {
    this.whitespace();
    if (!this.text.startsWith(token, this.offset)) return false;
    this.offset += token.length;
    return true;
  }
  private string(): string {
    this.whitespace();
    const match = /^"(?:[^"\\\x00-\x1f]|\\(?:["\\/bfnrt]|u[0-9a-fA-F]{4}))*"/.exec(this.text.slice(this.offset));
    if (!match) this.fail();
    this.offset += match[0].length;
    return JSON.parse(match[0]) as string;
  }
  private value(depth: number): unknown {
    if (depth > 128) throw new Error("bundle JSON is too deeply nested");
    this.whitespace();
    const character = this.text[this.offset];
    if (character === '"') return this.string();
    if (this.consume("{")) return this.object(depth + 1);
    if (this.consume("[")) return this.array(depth + 1);
    for (const [token, value] of [["null", null], ["true", true], ["false", false]] as const) {
      if (this.consume(token)) return value;
    }
    const match = /^-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?/.exec(this.text.slice(this.offset));
    if (!match) this.fail();
    this.offset += match[0].length;
    return wireInteger(match[0]);
  }
  private array(depth: number): unknown[] {
    const items: unknown[] = [];
    if (this.consume("]")) return items;
    do { items.push(this.value(depth)); } while (this.consume(","));
    if (!this.consume("]")) this.fail();
    return items;
  }
  private object(depth: number): Record<string, unknown> {
    const items: Record<string, unknown> = Object.create(null) as Record<string, unknown>;
    if (this.consume("}")) return items;
    do {
      const key = this.string();
      if (!this.consume(":")) this.fail();
      items[key] = this.value(depth);
    } while (this.consume(","));
    if (!this.consume("}")) this.fail();
    return items;
  }
}
