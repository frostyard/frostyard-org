import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { closeSync, constants, openSync, readSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import * as pagefind from "pagefind";

// Starlight calls writeFiles() and then close(), which kills the Pagefind
// process. Pagefind 1.5.2 answered writeFiles() before its writes had finished,
// so the kill could leave empty files in the deployed site. A named pipe stands
// in for a slow disk: the write cannot finish until this test reads it.

// Read one chunk: undefined while the pipe is empty, 0 bytes with no writer.
function readChunk(fd, size) {
  const buffer = Buffer.alloc(size);
  try {
    return buffer.subarray(0, readSync(fd, buffer));
  } catch (error) {
    if (error.code !== "EAGAIN") throw error;
  }
}

test("the search index is complete once Pagefind says it is written", {
  skip: process.platform === "win32" && "needs a named pipe",
  timeout: 30_000,
}, async t => {
  const lock = JSON.parse(await readFile(new URL("../../package-lock.json", import.meta.url), "utf8"));
  assert.deepEqual(
    Object.keys(lock.packages).filter(path => path.endsWith("node_modules/pagefind")),
    ["node_modules/pagefind"],
    "Starlight must use the copy of Pagefind that this test runs",
  );

  const root = await mkdtemp(join(tmpdir(), "pagefind-write-"));
  let fd;
  t.after(async () => {
    if (fd !== undefined) closeSync(fd);
    await pagefind.close();
    await rm(root, { recursive: true, force: true });
  });

  const { index } = await pagefind.createIndex();
  await index.addHTMLFile({ url: "/", content: "<html lang=\"en\"><body><h1>Frostyard</h1></body></html>" });
  // This file is several times larger than a pipe's buffer.
  const name = "pagefind-component-ui.js";
  const { files } = await index.getFiles();
  const expected = files.find(file => file.path === name).content;

  await mkdir(join(root, "out"));
  execFileSync("mkfifo", [join(root, "out", name)]);
  fd = openSync(join(root, "out", name), constants.O_RDONLY | constants.O_NONBLOCK);

  // What Starlight does: close as soon as writeFiles() resolves.
  const written = index.writeFiles({ outputPath: join(root, "out") }).then(() => pagefind.close());

  const chunks = [];
  while (!chunks.length) {
    const first = readChunk(fd, 1);
    if (first?.length) chunks.push(first);
    else await sleep(5);
  }
  // Stay slow long enough for an early answer to arrive and kill the process.
  await sleep(500);
  for (;;) {
    const chunk = readChunk(fd, 65536);
    if (chunk?.length === 0) break;
    if (chunk) chunks.push(chunk);
    else await sleep(5);
  }
  await written;

  assert.equal(Buffer.concat(chunks).length, Buffer.from(expected).length);
});
