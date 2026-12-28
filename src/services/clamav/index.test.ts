import { BunSocket } from "@effect/platform-bun";
import { createServer, type Socket } from "node:net";
import { describe, expect, it } from "@effect/vitest";
import { Effect, Layer, Stream } from "effect";
import { ClamAV, ClamAVTransport } from "./index";

const scanner = (port: number) =>
  ClamAV.layerWith({ host: "127.0.0.1", port }).pipe(
    Layer.provide(Layer.succeed(ClamAVTransport, BunSocket.makeNet)),
  );

const withServer = (handle: (socket: Socket) => void) =>
  Effect.acquireRelease(
    Effect.promise(
      () =>
        new Promise<{ port: number; close: () => void }>((resolve, reject) => {
          const server = createServer(handle);
          server.once("error", reject);
          server.listen(0, "127.0.0.1", () => {
            const address = server.address();
            if (!address || typeof address === "string")
              return reject(new Error("No TCP port"));
            resolve({ port: address.port, close: () => server.close() });
          });
        }),
    ),
    ({ close }) => Effect.sync(close),
  );

describe("ClamAV TCP client", () => {
  it.effect(
    "streams multiple chunks in one INSTREAM request and enforces the declared size",
    () =>
      Effect.scoped(
        Effect.gen(function* () {
          const { port } = yield* withServer((socket) => {
            let received = Buffer.alloc(0);
            socket.on("data", (chunk) => {
              received = Buffer.concat([received, chunk]);
              if (received.length !== 25) return;
              expect(received.subarray(0, 10).toString()).toBe("zINSTREAM\0");
              expect([...received.subarray(10)]).toEqual([
                0, 0, 0, 1, 1, 0, 0, 0, 2, 2, 3, 0, 0, 0, 0,
              ]);
              socket.end("stream: OK\0");
            });
          });
          const layer = ClamAV.layerWith({
            host: "127.0.0.1",
            port,
            maxScanBytes: 250_000_000,
            timeoutSeconds: 120,
          }).pipe(
            Layer.provide(Layer.succeed(ClamAVTransport, BunSocket.makeNet)),
          );
          yield* ClamAV.use((clamav) =>
            Effect.gen(function* () {
              if (!clamav.scanStream)
                return yield* Effect.die("Missing stream scanner");
              const stream = Stream.make(Uint8Array.of(1), Uint8Array.of(2, 3));
              expect(yield* clamav.scanStream({ stream, byteSize: 3 })).toEqual(
                { _tag: "Clean" },
              );
              expect(
                yield* clamav.scanStream({ stream, byteSize: 250_000_001 }),
              ).toEqual({ _tag: "Unscannable" });
              expect(
                yield* Effect.flip(
                  clamav.scanStream({ stream, byteSize: 150_000_000 }),
                ),
              ).toMatchObject({ reason: "ScanFailed" });
            }),
          ).pipe(Effect.provide(layer));
        }),
      ),
  );
  it.effect("sends the complete byte stream and accepts a framed reply", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const bytes = new Uint8Array(65_537).fill(23);
        const { port } = yield* withServer((socket) => {
          let received = Buffer.alloc(0);
          socket.on("data", (part) => {
            received = Buffer.concat([received, part]);
            if (received.length !== bytes.length + 22) return;
            expect(received.subarray(0, 10).toString()).toBe("zINSTREAM\0");
            expect(received.readUInt32BE(10)).toBe(65_536);
            expect(received.subarray(14, 65_550)).toEqual(
              Buffer.from(bytes.subarray(0, 65_536)),
            );
            expect(received.readUInt32BE(65_550)).toBe(1);
            expect(received[65_554]).toBe(23);
            expect(received.readUInt32BE(65_555)).toBe(0);
            socket.write("stream: ");
            socket.end("OK\0");
          });
        });
        const verdict = yield* ClamAV.use((clamav) =>
          clamav.scan({ bytes }),
        ).pipe(Effect.provide(scanner(port)));
        expect(verdict).toEqual({ _tag: "Clean" });
      }),
    ),
  );

  it.effect.each([
    ["stream: Eicar-Test-Signature FOUND\0", "Detected"],
    ["stream: Heuristics.Encrypted.Zip FOUND\0", "Unscannable"],
    ["INSTREAM size limit exceeded. ERROR\0", "Unscannable"],
    ["stream: OK", "InvalidReply"],
    ["stream: OK\0unexpected", "InvalidReply"],
    ["stream: Access denied ERROR\0", "ScanFailed"],
  ])("maps %s to %s", ([reply, expected]) =>
    Effect.scoped(
      Effect.gen(function* () {
        const { port } = yield* withServer((socket) => {
          let length = 0;
          socket.on("data", (part) => {
            length += part.length;
            if (length === 19) socket.end(reply);
          });
        });
        const result = yield* ClamAV.use((clamav) =>
          clamav.scan({ bytes: Uint8Array.of(1) }),
        ).pipe(
          Effect.map((verdict) => verdict._tag),
          Effect.catch((error) => Effect.succeed(error.reason)),
          Effect.provide(scanner(port)),
        );
        expect(result).toBe(expected);
      }),
    ),
  );
});
