import type {
  BackupBlobClient,
  BackupBlobInfo,
} from "../../src/lib/server/backup-presets";

interface StoredBlob {
  readonly uploadedAt: Date;
  readonly body: string;
}

/**
 * A Blob store in memory for the backup tests. `list` is the real service's string-prefix match over everything stored
 * (so a prefix that is too short lists, and rotation would delete, another organization's file), and every `list` and
 * `delete` call is recorded so a test can show which prefixes a run asked for.
 */
export class InMemoryBlobStore implements BackupBlobClient {
  readonly listedPrefixes: string[] = [];
  readonly deletedPathnames: string[] = [];
  private readonly blobs = new Map<string, StoredBlob>();
  private readonly clock: () => Date;

  constructor(clock: () => Date = () => new Date()) {
    this.clock = clock;
  }

  plant(pathname: string, uploadedAt: Date, body = "planted\n"): void {
    this.blobs.set(pathname, { uploadedAt, body });
  }

  pathnames(): string[] {
    return [...this.blobs.keys()].sort();
  }

  pathnamesUnder(prefix: string): string[] {
    return this.pathnames().filter((pathname) => pathname.startsWith(prefix));
  }

  bodyOf(pathname: string): string {
    const blob = this.blobs.get(pathname);
    if (blob === undefined) throw new Error(`No blob planted at ${pathname}`);
    return blob.body;
  }

  async upload(
    pathname: string,
    body: ReadableStream<Uint8Array>,
  ): Promise<void> {
    const decoder = new TextDecoder();
    const reader = body.getReader();
    let text = "";
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      text += decoder.decode(value);
    }
    this.blobs.set(pathname, { uploadedAt: this.clock(), body: text });
  }

  list(prefix: string): Promise<BackupBlobInfo[]> {
    this.listedPrefixes.push(prefix);
    return Promise.resolve(
      [...this.blobs.entries()]
        .filter(([pathname]) => pathname.startsWith(prefix))
        .map(([pathname, { uploadedAt }]) => ({ pathname, uploadedAt })),
    );
  }

  delete(pathnames: string[]): Promise<void> {
    for (const pathname of pathnames) {
      this.blobs.delete(pathname);
      this.deletedPathnames.push(pathname);
    }
    return Promise.resolve();
  }
}
