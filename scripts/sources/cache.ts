import { mkdir } from "node:fs/promises";

const CACHE = `${process.env.TMPDIR ?? "/tmp"}/skinner-box`;

/** The text at `url`, downloaded once and then read from the cache under `name` until that file is deleted. */
export async function cached(name: string, url: string, gunzip = false): Promise<string> {
  const file = Bun.file(`${CACHE}/${name}`);
  if (await file.exists()) return file.text();
  console.log(`downloading ${url}`);
  await mkdir(CACHE, { recursive: true });
  const res = await fetch(url);
  if (!res.ok) throw new Error(`download of ${url} failed: ${res.status}`);
  const bytes = new Uint8Array(await res.arrayBuffer());
  const text = new TextDecoder().decode(gunzip ? Bun.gunzipSync(bytes) : bytes);
  await Bun.write(file, text);
  return text;
}
