/**
 * A small IMAP client that saves a copy of a sent email into the mailbox's
 * Sent folder, as an email program would. Sending through SMTP never does
 * that by itself, so without it emails sent by the app don't show in Sent.
 *
 * Like smtp.ts it has no imports and doesn't open connections itself: the
 * caller passes a `Transport` (a Deno TLS socket on port 993 in the Edge
 * Functions, fakes in the tests). It logs in with the same mailbox address
 * and password used for sending.
 */

/** The same shapes as smtp.ts (repeated so this file has no imports). */
type Transport = {
  read(): Promise<Uint8Array | null>;
  write(data: Uint8Array): Promise<void>;
  startTls(): Promise<void>;
  close(): void;
};
type MailboxSettings = {
  host: string;
  port: number;
  username: string;
  password: string;
};

/** IMAP with TLS from the start (Afrihost cPanel: mail.<domain>, port 993). */
export const IMAP_PORT = 993;

export class ImapError extends Error {}

const encoder = new TextEncoder();
const decoder = new TextDecoder();

/** Reads IMAP response lines; a line ending in {n} carries n more bytes. */
class Lines {
  private buffer = "";
  constructor(private transport: Transport) {}

  private async fill() {
    const chunk = await this.transport.read();
    if (!chunk) throw new ImapError("The mail server closed the connection.");
    this.buffer += decoder.decode(chunk);
  }

  async next(): Promise<string> {
    let end = this.buffer.indexOf("\r\n");
    while (end < 0) {
      await this.fill();
      end = this.buffer.indexOf("\r\n");
    }
    let line = this.buffer.slice(0, end);
    this.buffer = this.buffer.slice(end + 2);
    // A literal (e.g. a folder name sent as {9}): append it and the rest.
    const literal = /\{(\d+)\}$/.exec(line);
    if (literal) {
      const size = Number(literal[1]);
      while (encoder.encode(this.buffer).length < size) await this.fill();
      line =
        line.slice(0, -literal[0].length) +
        JSON.stringify(this.buffer.slice(0, size));
      this.buffer = this.buffer.slice(size);
      line += await this.next();
    }
    return line;
  }
}

/** An IMAP string: quoted when plain ASCII, otherwise refused. */
function quoted(value: string) {
  if (!/^[\x20-\x7e]*$/.test(value))
    throw new ImapError(
      "The mailbox login has characters this app can’t send over IMAP.",
    );
  return `"${value.replace(/["\\]/g, "\\$&")}"`;
}

/** Reads a folder name from a LIST reply: quoted string or plain atom. */
function folderName(rest: string) {
  const q = /^"((?:[^"\\]|\\.)*)"$/.exec(rest.trim());
  return q ? q[1].replace(/\\(.)/g, "$1") : rest.trim();
}

export type ListedFolder = { name: string; flags: string[]; delimiter: string };

/** Parses `* LIST (\HasNoChildren \Sent) "." "INBOX.Sent"` lines. */
export function parseList(lines: string[]): ListedFolder[] {
  const folders: ListedFolder[] = [];
  for (const line of lines) {
    const m = /^\* LIST \(([^)]*)\) (NIL|"(?:[^"\\]|\\.)*") (.+)$/i.exec(line);
    if (!m) continue;
    folders.push({
      flags: m[1].split(/\s+/).filter(Boolean),
      delimiter: m[2].toUpperCase() === "NIL" ? "" : m[2].slice(1, -1),
      name: folderName(m[3]),
    });
  }
  return folders;
}

/**
 * The Sent folder: the one marked \Sent, else one named like Sent, else the
 * usual cPanel name (INBOX.Sent), which is then created.
 */
export function sentFolder(folders: ListedFolder[]) {
  const marked = folders.find((f) =>
    f.flags.some((flag) => flag.toLowerCase() === "\\sent"),
  );
  if (marked) return { name: marked.name, exists: true };
  const named = folders.find((f) =>
    /^(INBOX[./])?Sent( Items| Messages| Mail)?$/i.test(f.name),
  );
  if (named) return { name: named.name, exists: true };
  const delimiter = folders.find((f) => f.delimiter)?.delimiter ?? ".";
  const inboxChildren = folders.some((f) =>
    f.name.toUpperCase().startsWith(`INBOX${delimiter}`),
  );
  return {
    name: inboxChildren || delimiter === "." ? `INBOX${delimiter}Sent` : "Sent",
    exists: false,
  };
}

/**
 * Saves `message` (a complete email, as sent) into the Sent folder, marked
 * as read. Throws an `ImapError` with the server's explanation.
 */
export async function saveToSent(
  open: (settings: MailboxSettings) => Promise<Transport>,
  settings: MailboxSettings,
  message: string,
  timeoutMs = 30_000,
) {
  const server = { ...settings, port: IMAP_PORT };
  let transport: Transport | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () =>
        reject(
          new ImapError(
            `The mail server ${server.host}:${IMAP_PORT} didn’t answer in time.`,
          ),
        ),
      timeoutMs,
    );
  });
  const run = async () => {
    try {
      transport = await open(server);
    } catch (e) {
      throw new ImapError(
        `Couldn’t connect to ${server.host}:${IMAP_PORT}. ${e instanceof Error ? e.message : ""}`.trim(),
      );
    }
    const t = transport;
    const lines = new Lines(t);
    let counter = 0;
    const write = (text: string) => t.write(encoder.encode(text));
    /** Sends a command; resolves with its untagged lines once it's OK. */
    const command = async (text: string, step: string) => {
      const tag = `a${++counter}`;
      await write(`${tag} ${text}\r\n`);
      return finish(tag, step);
    };
    const finish = async (tag: string, step: string) => {
      const untagged: string[] = [];
      for (;;) {
        const line = await lines.next();
        if (line.startsWith(`${tag} `)) {
          const [, status, ...rest] = line.split(" ");
          if (status.toUpperCase() !== "OK")
            throw new ImapError(
              `${step} failed: ${rest.join(" ") || status}`.trim(),
            );
          return untagged;
        }
        untagged.push(line);
      }
    };

    const greeting = await lines.next();
    if (!/^\* (OK|PREAUTH)/i.test(greeting))
      throw new ImapError(`Connecting failed: ${greeting}`);
    await command(
      `LOGIN ${quoted(settings.username)} ${quoted(settings.password)}`,
      "Login",
    );
    const folder = sentFolder(
      parseList(await command(`LIST "" "*"`, "Listing folders")),
    );
    if (!folder.exists)
      await command(
        `CREATE ${quoted(folder.name)}`,
        "Creating the Sent folder",
      );
    const bytes = encoder.encode(message);
    const tag = `a${++counter}`;
    await write(
      `${tag} APPEND ${quoted(folder.name)} (\\Seen) {${bytes.length}}\r\n`,
    );
    // The server asks for the message with a "+" continuation.
    for (;;) {
      const line = await lines.next();
      if (line.startsWith("+")) break;
      if (line.startsWith(`${tag} `))
        throw new ImapError(
          `Saving to Sent failed: ${line.slice(tag.length + 1)}`,
        );
    }
    await t.write(bytes);
    await write("\r\n");
    await finish(tag, "Saving to Sent");
    await command("LOGOUT", "Logging out").catch(() => undefined);
    return { folder: folder.name };
  };
  const running = run();
  running.catch(() => undefined);
  try {
    return await Promise.race([running, timeout]);
  } finally {
    clearTimeout(timer);
    transport?.close();
  }
}
