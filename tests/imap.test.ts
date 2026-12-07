import test from "node:test";
import assert from "node:assert/strict";
import {
  IMAP_PORT,
  parseList,
  saveToSent,
  sentFolder,
} from "../supabase/functions/_shared/imap";

const encoder = new TextEncoder();
const decoder = new TextDecoder();

/**
 * A scripted IMAP server (cPanel/Dovecot style). It records commands and the
 * appended message; `folders` are its LIST replies.
 */
function fakeImap(
  options: {
    password?: string;
    folders?: string[];
    refuseAppend?: boolean;
    silent?: boolean;
  } = {},
) {
  const log: string[] = [];
  const created: string[] = [];
  let appended = "";
  let pending: Uint8Array[] = [
    encoder.encode("* OK [CAPABILITY IMAP4rev1] Dovecot ready.\r\n"),
  ];
  let waiting: ((v: Uint8Array | null) => void) | undefined;
  let partial = "";
  let literal: { tag: string; size: number; data: string } | null = null;
  const reply = (text: string) => {
    if (options.silent) return;
    const bytes = encoder.encode(text);
    if (waiting) {
      const w = waiting;
      waiting = undefined;
      w(bytes);
    } else pending.push(bytes);
  };
  const folders = options.folders ?? [
    '* LIST (\\HasNoChildren) "." INBOX',
    '* LIST (\\HasNoChildren \\Sent) "." "INBOX.Sent"',
    '* LIST (\\HasNoChildren \\Trash) "." "INBOX.Trash"',
  ];
  const handle = (line: string) => {
    log.push(line);
    const [tag, cmd] = line.split(" ");
    if (cmd === "LOGIN") {
      const ok = line.endsWith(`"${options.password ?? "secret"}"`);
      return reply(
        ok
          ? `${tag} OK Logged in\r\n`
          : `${tag} NO [AUTHENTICATIONFAILED] Authentication failed.\r\n`,
      );
    }
    if (cmd === "LIST")
      return reply([...folders, `${tag} OK List completed\r\n`].join("\r\n"));
    if (cmd === "CREATE") {
      created.push(line.slice(line.indexOf('"')));
      return reply(`${tag} OK Create completed\r\n`);
    }
    if (cmd === "APPEND") {
      if (options.refuseAppend)
        return reply(`${tag} NO [OVERQUOTA] Quota exceeded\r\n`);
      const size = Number(/\{(\d+)\}$/.exec(line)![1]);
      literal = { tag, size, data: "" };
      return reply("+ OK\r\n");
    }
    if (cmd === "LOGOUT")
      return reply(`* BYE\r\n${tag} OK Logout completed\r\n`);
    return reply(`${tag} BAD Unknown command\r\n`);
  };
  const transport = {
    async read() {
      if (pending.length) return pending.shift()!;
      return new Promise<Uint8Array | null>((resolve) => (waiting = resolve));
    },
    async write(data: Uint8Array) {
      let text = decoder.decode(data);
      while (text) {
        if (literal) {
          const take = text.slice(0, literal.size - literal.data.length);
          literal.data += take;
          text = text.slice(take.length);
          if (literal.data.length === literal.size) {
            appended = literal.data;
            const tag = literal.tag;
            literal = null;
            // The CRLF that ends the APPEND command, then its result.
            text = text.replace(/^\r\n/, "");
            partial = "";
            reply(`${tag} OK [APPENDUID 1 7] Append completed.\r\n`);
          }
          continue;
        }
        partial += text;
        text = "";
        let end = partial.indexOf("\r\n");
        while (end >= 0) {
          const line = partial.slice(0, end);
          partial = partial.slice(end + 2);
          if (line) handle(line);
          if (literal) {
            text = partial;
            partial = "";
            break;
          }
          end = partial.indexOf("\r\n");
        }
      }
    },
    async startTls() {},
    close() {},
  };
  return {
    transport,
    log,
    created,
    get appended() {
      return appended;
    },
    reset() {
      pending = [];
    },
  };
}

const settings = {
  host: "mail.example.co.za",
  port: 465,
  username: "info@example.co.za",
  password: "secret",
};
const message =
  "From: <info@example.co.za>\r\nTo: <a@b.co>\r\nSubject: Invoice\r\n\r\nHello\r\n.\r\nBye\r\n";

test("saves the sent email into the folder marked Sent, on port 993", async () => {
  const server = fakeImap();
  let opened = 0;
  const result = await saveToSent(
    async (s) => {
      opened = s.port;
      return server.transport;
    },
    settings,
    message,
  );
  assert.equal(opened, IMAP_PORT);
  assert.deepEqual(result, { folder: "INBOX.Sent" });
  assert.equal(server.appended, message);
  assert.match(server.log[0], /^a1 LOGIN "info@example.co.za" "secret"$/);
  assert.ok(
    server.log.some((l) =>
      new RegExp(
        `APPEND "INBOX.Sent" \\(\\\\Seen\\) \\{${message.length}\\}$`,
      ).test(l),
    ),
  );
  assert.deepEqual(server.created, []);
});

test("finds Sent by name, or creates the usual cPanel folder", async () => {
  assert.deepEqual(
    sentFolder(
      parseList([
        '* LIST (\\HasNoChildren) "/" INBOX',
        '* LIST (\\HasNoChildren) "/" "Sent Items"',
      ]),
    ),
    { name: "Sent Items", exists: true },
  );
  const server = fakeImap({
    folders: [
      '* LIST (\\HasChildren) "." INBOX',
      '* LIST () "." "INBOX.Drafts"',
    ],
  });
  const result = await saveToSent(
    async () => server.transport,
    settings,
    message,
  );
  assert.deepEqual(result, { folder: "INBOX.Sent" });
  assert.deepEqual(server.created, ['"INBOX.Sent"']);
  assert.equal(server.appended, message);
});

test("reports the server's reason: wrong password, full mailbox, no answer", async () => {
  await assert.rejects(
    saveToSent(
      async () => fakeImap({ password: "other" }).transport,
      settings,
      message,
    ),
    /Login failed: \[AUTHENTICATIONFAILED\] Authentication failed\./,
  );
  await assert.rejects(
    saveToSent(
      async () => fakeImap({ refuseAppend: true }).transport,
      settings,
      message,
    ),
    /Saving to Sent failed: NO \[OVERQUOTA\] Quota exceeded/,
  );
  await assert.rejects(
    saveToSent(
      async () => {
        throw new Error("connection refused");
      },
      settings,
      message,
    ),
    /Couldn’t connect to mail.example.co.za:993\. connection refused/,
  );
  const silent = fakeImap({ silent: true });
  silent.reset();
  await assert.rejects(
    saveToSent(async () => silent.transport, settings, message, 50),
    /didn’t answer in time/,
  );
  // Quotes and backslashes in the password are escaped.
  const tricky = fakeImap({ password: 'p\\"w' });
  await saveToSent(
    async () => tricky.transport,
    { ...settings, password: 'p"w' },
    message,
  );
  assert.match(tricky.log[0], /"p\\"w"$/);
});
