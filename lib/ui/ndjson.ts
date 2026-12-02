import { streamEventSchema, type StreamEvent } from "@/lib/analysisSchemas";

export function createNdjsonParser(): (chunk: string) => StreamEvent[] {
  let buffer = "";
  return (chunk) => {
    buffer += chunk;
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";
    const events: StreamEvent[] = [];
    for (const line of lines) {
      const trimmed = line.trim();
      if (trimmed === "") continue;
      try {
        const parsed = streamEventSchema.safeParse(JSON.parse(trimmed));
        if (parsed.success) events.push(parsed.data);
      } catch {
        continue;
      }
    }
    return events;
  };
}
